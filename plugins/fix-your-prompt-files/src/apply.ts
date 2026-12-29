import type { PromptCheck, PromptEntry, PromptPending, PromptSide, PromptSideName, PromptWritten } from '../contract';
import { changeApplied, changePlace, changeUndone, changeWritten, isPromptFile, writtenState, type PromptPlace } from './change';
import { holdsQuote, isPlain } from './entries';
import { sideDrawn, type Drawn } from './node';
import { backupPath, entryChange, entryRead, isMissing, isPassing, message, type Files } from './store';

// What a press does to a prompt file, in this order: the file's bytes from before and a pending record are saved, the
// file is written and read back, the entry is marked. A write that fails puts the bytes back; a chat that dies on the way
// leaves the pending record for the next sweep, which settles it by what the file holds.

/** Text a file is read for; a prompt file is far smaller. */
export const READ_CAP = 2 * 1024 * 1024;
/** A pending record this young may be another chat's write under way. */
export const SETTLE_AFTER_MS = 60_000;
/**
 * A file changed this long after a write began is someone's edit. Within it, one that cut the file to the first part of that
 * write reads as the write cut short, and is restored over: the bytes and the time cannot tell them apart.
 */
const WRITE_MOST_MS = 10_000;
const CHANGED = 'It changed since it was drawn: look at it as it stands now, then press again.';

export type Report = (level: 'info' | 'warning' | 'error', event: string, text: string, error?: unknown) => void;

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const isSame = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((byte, i) => byte === b[i]);
/** What a write begun at `when` leaves when it is cut short; a later edit that only shortened the file holds the same bytes, but not that time. */
const isCutShort = (part: Uint8Array, whole: Uint8Array, mtimeMs: number | undefined, when: number): boolean => part.length < whole.length && part.every((byte, i) => byte === whole[i]) && (mtimeMs === undefined || mtimeMs <= when + WRITE_MOST_MS);

/** The text that gives back these very bytes, a byte order mark included; undefined for bytes that are not UTF-8. */
function textOf(bytes: Uint8Array): string | undefined {
  const text = new TextDecoder().decode(bytes);
  return [text, `\ufeff${text}`].find((form) => isSame(encode(form), bytes));
}

type Ready = { isReady: true; line: number; real: string; place: PromptPlace; text: string; version: number };

/** Whether a side's change can be written now: read afresh, never off an older look. */
export async function changeCheck(files: Files, side: PromptSide, shown: (path: string) => string): Promise<Ready | Extract<PromptCheck, { isReady: false }>> {
  const no = (why: string) => ({ isReady: false as const, why });
  if (side.blocked !== undefined) return no(side.blocked);
  if (isPlain(side)) return no('the suggestion is in plain words, with no exact ones');
  if (side.path === undefined) return no(`no file found for “${side.source}”`);
  if (!isPromptFile(side.path)) return no('it is not a text file of prompts (.md, .mdc, .txt)');
  try {
    const at = await files.stat(side.path, { resolve: true });
    if (at.kind !== 'file' || at.realPath === undefined || at.size > READ_CAP) return no('the file cannot be opened');
    if (!isPromptFile(at.realPath)) return no('its link leads to a file that is not a prompt');
    const { version } = await files.stat(at.realPath);
    if (version === undefined) return no('the file cannot be written safely here');
    const text = textOf(await files.readBytes(at.realPath));
    if (text === undefined) return no('the file is not UTF-8 text');
    const place = changePlace(text, side.change);
    if ('at' in place) return { isReady: true, line: place.line, real: at.realPath, place, text, version };
    return no(holdsQuote(text, side.order) || holdsQuote(text, side.change.old) ? place.why : `its words were not found in ${shown(side.path)}`);
  } catch (error) {
    return no(isMissing(error) ? 'the file is gone' : `the file cannot be read (${message(error)})`);
  }
}

/** The entry once its write or undo landed. */
function landed(entry: PromptEntry, pending: PromptPending): PromptEntry {
  const { pending: _, moved: __, ...rest } = entry;
  if (pending.what === 'write') return { ...rest, state: 'fixed', isSeen: true, last: pending.when, written: pending.written };
  const { written: ___, ...open } = rest;
  return { ...open, state: 'open', last: pending.when };
}

function cleared(entry: PromptEntry): PromptEntry {
  const { pending: _, ...rest } = entry;
  return rest;
}

/** Two chats can write at one moment: a written change is told by all it holds, never by its time alone. */
const writtenKey = ({ side, real, old, new: next, before, after, at, line, when }: PromptWritten): string => JSON.stringify([side, real, old, next, before, after, at, line, when]);
const pendingKey = ({ what, when, at, written }: PromptPending): string => JSON.stringify([what, when, at, writtenKey(written)]);
const isOf = (entry: PromptEntry | undefined, pending: PromptPending): boolean => entry?.pending !== undefined && pendingKey(entry.pending) === pendingKey(pending);

/** Saves what became of a pending record; the entry as it stands for this chat, saved or not. */
async function close(files: Files, dir: string, entry: PromptEntry, pending: PromptPending, isLanded: boolean): Promise<{ entry: PromptEntry; error?: unknown }> {
  const to = isLanded ? landed : cleared;
  try {
    // A landed write is marked whatever another chat made of the record meanwhile; a dropped one only drops its own.
    return { entry: (await entryChange(files, dir, entry.id, (disk) => (isOf(disk, pending) || isLanded ? to(disk ?? entry, pending) : undefined))) ?? to(entry, pending) };
  } catch (error) {
    return { entry: to(entry, pending), error };
  }
}

/** The bytes from before, put back over a failed write; an edit that is not that write's own is left alone. */
async function restore(files: Files, real: string, original: Uint8Array, intended: Uint8Array, when: number): Promise<'restored' | 'left' | 'failed'> {
  try {
    const { version, mtimeMs } = await files.stat(real), now = await files.readBytes(real);
    if (isSame(now, original)) return 'restored';
    if (!isSame(now, intended) && !isCutShort(now, intended, mtimeMs, when)) return 'left';
    if (version === undefined || !(await files.writeIf(real, original, version))) return 'left';
    return isSame(await files.readBytes(real), original) ? 'restored' : 'failed';
  } catch {
    return 'failed';
  }
}

/** What to tell a person whose press waits on saved bytes that will not read by themselves; undefined when waiting helps. */
const backupStuck = (error: unknown, backup: string, real: string): string | undefined =>
  isMissing(error) || isPassing(error) ? undefined : `an earlier write to it was left half done, and its saved bytes at ${backup} cannot be read. Make that file readable, or check ${real} yourself and delete ${backup}, then press again`;

/** The same for the prompt file the write went to. */
const fileStuck = (error: unknown, real: string): string | undefined =>
  isMissing(error) || isPassing(error) ? undefined : `an earlier write to it was left half done, and ${real} cannot be read (${message(error)}). Make that file readable, then press again`;

/**
 * Settles a pending record by what the file holds: the intended bytes land it, the bytes from before drop it, a part of
 * the intended ones is put back, any other edit closes the record with a warning. `isSaved` false: the list could not take the
 * outcome, `entry` still says it.
 */
export async function entrySettle(files: Files, dir: string, entry: PromptEntry, now: number, report: Report): Promise<{ entry: PromptEntry; isSaved: boolean; isLanded?: boolean; why?: string }> {
  const pending = entry.pending!, { written } = pending, backup = backupPath(dir, entry.id), stays = { entry, isSaved: true };
  const unchecked = `a change to ${written.real} was left half done and cannot be checked`;
  let original: Uint8Array | undefined, lost: unknown, current: Uint8Array | undefined, mtimeMs: number | undefined;
  try { original = await files.readBytes(backup); }
  catch (error) {
    // Bytes that are gone never come back; a read that failed may work at the next look.
    if (!isMissing(error)) {
      report('error', 'pending-unsettled', `${unchecked}; its earlier bytes at ${backup} cannot be read`, error);
      return { ...stays, why: backupStuck(error, backup, written.real) };
    }
    lost = error;
  }
  try { ({ mtimeMs } = await files.stat(written.real)); current = await files.readBytes(written.real); }
  catch (error) {
    // A file that is gone leaves nothing to settle; one that failed to read may read at the next look.
    if (!isMissing(error) || now - pending.when < SETTLE_AFTER_MS) {
      report('error', 'pending-unsettled', `${unchecked}${original === undefined ? '' : `; its earlier bytes are saved at ${backup}`}`, error);
      return { ...stays, why: fileStuck(error, written.real) };
    }
    report('error', 'pending-gone', `${unchecked}: the file is gone, so the record is dropped${original === undefined ? '' : `; its earlier bytes are saved at ${backup}`}`, error);
    current = undefined;
  }
  const before = original === undefined ? undefined : textOf(original), [from, to] = pending.what === 'write' ? [written.old, written.new] : [written.new, written.old];
  const done = async (isLanded: boolean) => {
    const out = await close(files, dir, entry, pending, isLanded);
    if (out.error !== undefined) report('warning', 'pending-unsaved', `what became of a change to ${written.real} could not be saved`, out.error);
    return { entry: out.entry, isSaved: out.error === undefined, isLanded };
  };
  if (current === undefined) return done(false);
  const found = current;
  const doneByState = () => done(writtenState(textOf(found) ?? '', written) === (pending.what === 'write' ? 'stands' : 'back'));
  // Without the bytes from before nothing can be compared or put back: the record would stand for good.
  if (original === undefined || before === undefined) {
    if (now - pending.when < SETTLE_AFTER_MS) return stays;
    report('error', 'backup-lost', `a change to ${written.real} was left half done and ${backup} does not give its earlier bytes; the entry is closed by what the file holds now; check that file, it may be cut short`, lost ?? new Error('it is not UTF-8 text'));
    return doneByState();
  }
  const intended = encode(before.slice(0, pending.at) + to + before.slice(pending.at + from.length));
  if (isSame(current, intended)) return done(true);
  if (now - pending.when < SETTLE_AFTER_MS) return stays;
  if (isSame(current, original)) return done(false);
  if (isCutShort(current, intended, mtimeMs, pending.when)) {
    if ((await restore(files, written.real, original, intended, pending.when)) === 'restored') return done(false);
    report('error', 'restore-failed', `${written.real} may be cut short and could not be put back; its earlier bytes are saved at ${backup}`);
    return stays;
  }
  report('warning', 'pending-edited', `${written.real} was edited while a change to it was half done; its earlier bytes are at ${backup}`);
  return doneByState();
}

export type PressAsk = { id: string; drawn?: Drawn; now: number; shown: (path: string) => string } & ({ what: 'write'; side: PromptSideName } | { what: 'undo' });
export type PressAnswer = {
  /** What the person reads; absent after a write that needs no word. */
  said?: string;
  /** The entry as it stands now. */
  entry?: PromptEntry;
  /** Set when the prompt file was changed: what the chat is told. */
  changed?: { path: string; before: string; after: string };
};

type Plan = { real: string; text: string; version: number; next: string; at: number; written: PromptWritten };

const differs = (drawn: Drawn | undefined, now: Drawn): boolean => drawn !== undefined && (drawn.path !== now.path || drawn.old !== now.old || drawn.new !== now.new || drawn.said !== now.said);

const sideDiffers = (drawn: Drawn | undefined, side: PromptSide): boolean => differs(drawn, sideDrawn(side));

async function writePlan(files: Files, entry: PromptEntry, ask: PressAsk & { what: 'write' }): Promise<Plan | { why: string } | { said: string }> {
  const side = entry.sides[ask.side];
  if (entry.state !== 'open' || side === undefined) return { why: 'this entry is closed already' };
  if (sideDiffers(ask.drawn, side)) return { said: CHANGED };
  const check = await changeCheck(files, side, ask.shown);
  if (!check.isReady) return { why: check.why };
  const { real, text, version, place } = check;
  return { real, text, version, at: place.at, next: changeApplied(text, place), written: changeWritten(text, place, { side: ask.side, real, when: ask.now }) };
}

async function undoPlan(files: Files, entry: PromptEntry, ask: PressAsk): Promise<Plan | { why: string } | { said: string }> {
  const { written } = entry;
  if (entry.state !== 'fixed' || written === undefined) return { said: 'Nothing to undo.' };
  if (differs(ask.drawn, { path: written.real, old: written.old, new: written.new })) return { said: CHANGED };
  if (!isPromptFile(written.real)) return { why: 'it is not a text file of prompts (.md, .mdc, .txt)' };
  try {
    const at = await files.stat(written.real, { resolve: true });
    if (at.kind !== 'file' || at.realPath !== written.real) return { why: 'the written file is a link or a folder now' };
    const { version } = await files.stat(written.real), text = textOf(await files.readBytes(written.real));
    if (version === undefined) return { why: 'the file cannot be written safely here' };
    if (text === undefined) return { why: 'the file is not UTF-8 text any more' };
    const back = changeUndone(text, written);
    return 'why' in back ? back : { real: written.real, text, version, at: back.at, next: back.text, written };
  } catch (error) {
    return { why: isMissing(error) ? 'the file is gone' : `the file cannot be read (${message(error)})` };
  }
}

/** One press that hands a side's change to Claude: the entry closes, and `why` is what keeps the plugin from writing it. */
export async function pressHand(files: Files, dir: string, ask: PressAsk & { what: 'write' }): Promise<{ entry?: PromptEntry; why: string } | { entry?: PromptEntry; said: string }> {
  const { entry } = await entryRead(files, dir, ask.id), side = entry?.sides[ask.side];
  if (entry?.state !== 'open' || side === undefined) return { said: 'Not handed over: this entry is closed already.', ...(entry === undefined ? {} : { entry }) };
  if (entry.pending !== undefined) {
    const backup = backupPath(dir, ask.id), { real } = entry.pending.written;
    // The sweep reports the reads' errors; here they only pick the words.
    const why = await files.readBytes(backup).then(
      () => files.readBytes(real).then(() => undefined, (error: unknown) => fileStuck(error, real)),
      (error: unknown) => backupStuck(error, backup, real),
    );
    return { said: `Not handed over: ${why ?? 'an earlier write to it is not settled yet; try again in a minute'}.`, entry };
  }
  const check = await changeCheck(files, side, ask.shown);
  if (check.isReady) return { said: 'Not handed over: the file can be written now. Press again to fix it.', entry };
  let isTaken = false;
  const stands = await entryChange(files, dir, ask.id, (disk) => {
    const now = disk?.sides[ask.side];
    isTaken = disk?.state === 'open' && disk.pending === undefined && now !== undefined && !sideDiffers(ask.drawn, now);
    return isTaken ? { ...disk!, state: 'handed', isSeen: true, last: ask.now } : undefined;
  });
  return isTaken ? { entry: stands!, why: check.why } : { said: CHANGED, ...(stands === undefined ? {} : { entry: stands }) };
}

/** One press on a write or an undo button. */
export async function pressApply(files: Files, dir: string, ask: PressAsk, report: Report): Promise<PressAnswer> {
  const isWrite = ask.what === 'write', verb = isWrite ? 'Not written' : 'Not undone', noun = isWrite ? 'write' : 'undo';
  // What an undo saves first is the changed text, never the original.
  const saved = `Its ${isWrite ? 'original' : 'text from before the undo'} is saved at ${backupPath(dir, ask.id)}`;
  let entry = (await entryRead(files, dir, ask.id)).entry;
  if (entry === undefined) return { said: isWrite ? 'Not written: this entry is closed already.' : 'Nothing to undo.' };
  const no = (why: string): PressAnswer => ({ said: `${verb}: ${why}.`, ...(entry === undefined ? {} : { entry }) });
  if (entry.pending !== undefined) {
    const pending = entry.pending, settled = await entrySettle(files, dir, entry, ask.now, report);
    entry = settled.entry;
    if (entry.pending !== undefined) return no(settled.why ?? 'an earlier write to it is not settled yet; try again in a minute');
    // The record still on the list needs its backup: it is closed there before this press saves over that file.
    if (!settled.isSaved) {
      const closed = settled.isLanded === true ? landed : cleared;
      try { entry = (await entryChange(files, dir, ask.id, (disk) => (isOf(disk, pending) ? closed(disk!, pending) : undefined))) ?? entry; }
      catch (error) { return no(`the list could not be saved, so nothing was touched (${message(error)})`); }
    }
  }
  const plan = ask.what === 'write' ? await writePlan(files, entry, ask) : await undoPlan(files, entry, ask);
  if ('said' in plan) return { said: plan.said, entry };
  if ('why' in plan) return no(plan.why);

  const original = encode(plan.text), intended = encode(plan.next), backup = backupPath(dir, ask.id);
  const isClaimable = (now: PromptEntry | undefined): boolean => {
    if (now === undefined || now.pending !== undefined || now.state !== (isWrite ? 'open' : 'fixed')) return false;
    if (ask.what === 'undo') return now.written !== undefined && writtenKey(now.written) === writtenKey(plan.written);
    const side = now.sides[ask.side];
    return side !== undefined && !sideDiffers(ask.drawn, side);
  };
  let earlier: Uint8Array | undefined;
  /** A press that claimed nothing gives back the bytes it saved over, unless a record on the list or a later save needs the file. */
  const putBack = async (): Promise<void> => {
    if (earlier === undefined) return;
    try {
      if ((await entryRead(files, dir, ask.id)).entry?.pending !== undefined) return;
      const { version } = await files.stat(backup);
      if (version !== undefined && isSame(await files.readBytes(backup), original)) await files.writeIf(backup, earlier, version);
    } catch (error) {
      report('warning', 'backup-not-restored', `the bytes saved before at ${backup} could not be put back`, error);
    }
  };
  try {
    // The version first, then the list: a backup another chat saves from here on makes this write miss, and a record it
    // claimed before is seen on the list.
    const version = await files.stat(backup).then((at) => at.version, (error: unknown) => { if (isMissing(error)) return 0; throw error; });
    const disk = (await entryRead(files, dir, ask.id)).entry;
    if (!isClaimable(disk)) return { said: CHANGED, ...(disk === undefined ? {} : { entry: disk }) };
    if (version !== 0) earlier = await files.readBytes(backup).catch((error: unknown) => {
      // Saved over now, those bytes are gone: where the read may work a moment later, the press waits for it.
      if (isPassing(error)) throw error;
      report('warning', 'backup-unread', `the bytes saved before at ${backup} cannot be read, so they cannot be kept`, error);
      return undefined;
    });
    if (version === undefined || !(await files.writeIf(backup, original, version))) throw new Error('it changed just now');
    if (!isSame(await files.readBytes(backup), original)) throw new Error('it does not read back');
  } catch (error) {
    await putBack();
    return no(`the original could not be saved first, so nothing was touched (${message(error)})`);
  }
  const pending: PromptPending = { what: ask.what, written: plan.written, at: plan.at, when: ask.now };
  let isClaimed = false;
  try {
    const stands = await entryChange(files, dir, ask.id, (disk) => {
      isClaimed = isClaimable(disk);
      return isClaimed ? { ...disk!, pending } : undefined;
    });
    if (!isClaimed) {
      await putBack();
      return { said: CHANGED, ...(stands === undefined ? {} : { entry: stands }) };
    }
    entry = stands!;
  } catch (error) {
    await putBack();
    return no(`the list could not be saved, so nothing was touched (${message(error)})`);
  }

  /** Drops the claimed record; false when the list could not take that, which leaves it for the next sweep. */
  const drop = async (): Promise<boolean> => {
    const out = await close(files, dir, entry!, pending, false);
    entry = out.entry;
    if (out.error !== undefined) report('warning', 'pending-unsaved', `what became of a change to ${plan.real} could not be saved`, out.error);
    return out.error === undefined;
  };

  // Saved once more, now that the record is claimed: a press on the entry's other side that read the list before the claim
  // may have saved its own file over this backup, and one that has not saved yet misses after this.
  try {
    await files.write(backup, original);
    if (!isSame(await files.readBytes(backup), original)) throw new Error('it does not read back');
  } catch (error) {
    await drop();
    await putBack();
    return no(`the original could not be saved first, so nothing was touched (${message(error)})`);
  }

  try {
    if (!(await files.writeIf(plan.real, intended, plan.version))) {
      return no((await drop()) ? 'the file changed just now. Press again' : 'the file changed just now. The list could not be saved either, so press again in a minute');
    }
    if (!isSame(await files.readBytes(plan.real), intended)) throw new Error('it does not read back as written');
  } catch (error) {
    report('error', 'write-failed', `writing ${plan.real} failed`, error);
    const how = await restore(files, plan.real, original, intended, pending.when);
    if (how === 'restored') {
      await drop();
      return no(`the ${noun} failed (${message(error)}) and the file is as it was`);
    }
    return { said: `The ${noun} failed (${message(error)}) and ${how === 'left' ? 'the file has changed since, so it was left alone' : 'the file could not be put back'}. ${saved}`, entry };
  }

  const out = await close(files, dir, entry, pending, true);
  const side = plan.written.side, path = out.entry.sides[side]?.path ?? plan.real;
  const changed = { path, before: isWrite ? plan.written.old : plan.written.new, after: isWrite ? plan.written.new : plan.written.old };
  if (out.error !== undefined) {
    report('error', 'mark-failed', `${plan.real} was changed but the list could not be saved`, out.error);
    return { said: `The file WAS changed${isWrite ? '' : ' back'}, but the list could not be saved (${message(out.error)}). ${saved}`, entry: out.entry, changed };
  }
  return { ...(isWrite ? {} : { said: 'Undone: the file reads as it did before.' }), entry: out.entry, changed };
}
