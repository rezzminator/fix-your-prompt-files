import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register, RenderElement, UiPressArgument } from 'claude-code';
import type { PromptCheck, PromptEntry, PromptQuiet, PromptSide, PromptSideName } from '../contract';
import { changeApplied, changePlace, changeUndone, changeWritten, isPromptFile, type PromptPlace } from '../src/change';
import { entriesSorted, entriesStale, entryAgain, entryIsGone, entryMet, entryNew, entryParse, holdsQuote, SIDE_NAMES, type PromptFinding } from '../src/entries';
import { crackPixels, headlinePixels, pixelRuns, type PixelRun } from '../src/headline';
import { cardRows, listParts, listText, quietRow, quietText } from '../src/list';
import { isPress, pressKey, rowWidth, type Press, type Row } from '../src/node';
import { endFlush, levelRow, onScreen, pluginLogDir, PluginLogQueue, type FlushResult, type PluginLogIo, type PluginLogLevel } from '../src/plugin-log';
import { checkKey, crackFrom, posterOf, titleGrounds, type Slab } from '../src/poster';
import { pathText, pluginsInstalled, promptFileCandidates, type PromptPlaces } from '../src/prompt-files';
import { agentLine, changedLine, findingOf, FLAG_TOOL, flagAnswer, IMPROVE_ANSWER, IMPROVE_TOOL, LOOK_LINE, TOOLS } from '../src/tools';
import { VERSION } from '../src/version';

// Thin adapter: what is said, measured and decided lives in src/. The model reports through two tools; a finding becomes
// one JSON file in the list directory every chat on the machine shares, and shows here: a new conflict as the poster
// until it is dismissed, one met again and a bad wording as one quiet line. Nothing is written to a prompt file but by a
// press on the button that stands under the whole change.

const NAME = 'fix-your-prompt-files';
const PANE = 'prompt-files';
const PANE_TITLE = 'Prompt files';
const COMMAND = 'prompt-files';
const DEFAULT_LIST_DIR = '~/.local/state/fix-your-prompt-files/list';
/** Text a file is read for; a prompt file is far smaller. */
const READ_CAP = 2 * 1024 * 1024;
/** Quiet lines on screen at once. */
const QUIET_MOST = 3;
const FALLBACK_COLUMNS = 100;
/** Under this many rows for the band the terminal is too short for an inline list. */
const SHORT_ROWS = 18;

const ENTRIES = atom({ plugin: 'fix-your-prompt-files', key: 'entries' } as const, [] as PromptEntry[]);
const HUGE = atom({ plugin: 'fix-your-prompt-files', key: 'huge' } as const, [] as string[]);
const QUIET = atom({ plugin: 'fix-your-prompt-files', key: 'quiet' } as const, [] as PromptQuiet[]);
const CHECKS = atom({ plugin: 'fix-your-prompt-files', key: 'checks' } as const, {} as Record<string, PromptCheck>);
const ARRIVED = atom({ plugin: 'fix-your-prompt-files', key: 'arrived' } as const, [] as string[]);
const TURNED = atom({ plugin: 'fix-your-prompt-files', key: 'turned' } as const, null as { id: string; side: PromptSideName } | null);
const OPEN = atom({ plugin: 'fix-your-prompt-files', key: 'open' } as const, null as string | null);
const SAID = atom({ plugin: 'fix-your-prompt-files', key: 'said' } as const, {} as Record<string, string>);
const CALLS = atom({ plugin: 'fix-your-prompt-files', key: 'calls' } as const, {} as Record<string, string>);

type Log = { queue: PluginLogQueue; session?: string };
type State = {
  listDir: string;
  home?: string;
  config?: string;
  cwd: string;
  /** Rows the band above the prompt was last given. */
  bandRows: number;
  /** The tools not registered yet, in their fixed order, and whether a late try was spent on them. */
  toolsDue: readonly (typeof TOOLS)[number][];
  isRetried: boolean;
  /** Prompt files this session is known to have loaded. */
  loaded: Set<string>;
  /** The agents ('' for the main chat) whose request already carries the look line. */
  looked: Set<string>;
  /** Lines the main chat is owed, sent with its next tool result or prompt. */
  owed: string[];
  /** The list's reads and writes, one after another. */
  work: Promise<unknown>;
  logWork: Promise<void>;
  log?: Log;
  logFailed: boolean;
};

function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  const failure = typeof error === 'object' && error !== null ? (error as { kind?: unknown; message?: unknown }) : {};
  return String(failure.message ?? failure.kind ?? error);
}
const isMissing = (error: unknown): boolean => /ENOENT|ENOTDIR/.test(message(error));

// ---- logging: the plugin log (src/plugin-log.ts), off the hook's path ------------------------------------------------

function pluginLogScreen($: EngineInterface, line: string): void {
  try { $.ui.log(line); }
  catch { /* The screen itself is unavailable; do not fail hook work. */ }
}

function pluginLogIo($: EngineInterface): PluginLogIo {
  return {
    run: async (argv, cwd) => {
      try { return await $.process.run(argv, cwd === undefined ? { timeoutMs: 15_000 } : { cwd, timeoutMs: 15_000 }); }
      catch (error) { throw new Error(`$.process.run failed: ${message(error)}`); }
    },
    read: (path) => $.fs.read(path),
    stat: (path) => $.fs.stat(path),
  };
}

async function flushQueue($: EngineInterface, queue: PluginLogQueue): Promise<FlushResult> {
  const result = await queue.flush(pluginLogIo($));
  if (result.screen !== undefined) pluginLogScreen($, result.screen);
  return result;
}

async function queuePluginLog(st: State, $: EngineInterface, level: PluginLogLevel, event: string, msg: string, where: string, detail?: Record<string, unknown>): Promise<void> {
  if (st.log === undefined) {
    let session: string | undefined;
    try { session = await $.session.id(); }
    catch (error) { $.ui.log(`${NAME}: plugin log session id unreadable: ${message(error)}`, { to: 'debug' }); }
    st.log = { queue: new PluginLogQueue(pluginLogDir(await $.env.get('PLUGIN_LOG_DIR'), await $.env.get('HOME'), NAME), NAME, VERSION), ...(session === undefined ? {} : { session }) };
  }
  const log = st.log;
  log.queue.add(levelRow({ plugin: NAME, version: VERSION, level, event, msg, where: `hooks/${NAME}.tsx#${where}`, ...(log.session === undefined ? {} : { session: log.session }), ...(detail === undefined ? {} : { detail }) }, await $.clock.now()));
  st.logFailed = false;
  void flushQueue($, log.queue);
}

function plog(st: State, $: EngineInterface, level: PluginLogLevel, event: string, msg: string, where: string, detail?: Record<string, unknown>): void {
  st.logWork = st.logWork.then(() => queuePluginLog(st, $, level, event, msg, where, detail)).catch((error: unknown) => {
    if (!st.logFailed) pluginLogScreen($, `${NAME}: plugin log initialization/row failed: ${message(error)}`);
    st.logFailed = true;
  });
}

/** A failure: its row, and its line on screen for an error row only. */
function fault(st: State, $: EngineInterface, level: PluginLogLevel, event: string, where: string, error: unknown, text: string): void {
  plog(st, $, level, event, text, where, { error: message(error) });
  try { $.ui.log(`${NAME}: ${text}: ${message(error)}`, onScreen(level) ? undefined : { to: 'debug' }); }
  catch { /* The screen itself is unavailable. */ }
}

// ---- the shared list -------------------------------------------------------------------------------------------------

/** Runs `step` after every list step before it, so two calls of one turn cannot lose each other's entry. */
function inTurn<T>(st: State, step: () => Promise<T>): Promise<T> {
  const run = st.work.then(step, step);
  st.work = run.catch(() => undefined);
  return run;
}

/** Every entry on disk; a file that is not one is named in the log and left alone. */
async function entriesRead(st: State, $: EngineInterface): Promise<PromptEntry[]> {
  let names: string[];
  try { names = (await $.fs.list(st.listDir)).filter((file) => file.kind === 'file' && file.name.endsWith('.json')).map((file) => file.name); }
  catch (error) { if (isMissing(error)) return []; throw error; }
  const read = await Promise.all(names.map(async (name) => {
    try {
      const entry = entryParse(await $.fs.read(`${st.listDir}/${name}`));
      if (entry === undefined || `${entry.id}.json` !== name) throw new Error('not an entry of this version');
      return entry;
    } catch (error) {
      if (!isMissing(error)) fault(st, $, 'warning', 'entry-unread', 'entriesRead', error, `the list entry ${name} could not be read and is left alone`);
      return undefined;
    }
  }));
  return read.filter((entry) => entry !== undefined);
}

const entrySave = (st: State, $: EngineInterface, entry: PromptEntry): Promise<void> => $.fs.write(`${st.listDir}/${entry.id}.json`, `${JSON.stringify(entry, null, 2)}\n`);

/** A prompt file's text: null when it is gone, undefined when it could not be read. */
async function promptText(st: State, $: EngineInterface, path: string): Promise<string | null | undefined> {
  try {
    const { size, kind } = await $.fs.stat(path);
    if (kind !== 'file' || size > READ_CAP) return undefined;
    return await $.fs.read(path);
  } catch (error) {
    if (isMissing(error)) return null;
    fault(st, $, 'info', 'prompt-unread', 'promptText', error, `the prompt file ${path} could not be read`);
    return undefined;
  }
}

const isPlace = (place: PromptPlace | { why: string } | (PromptPlace & { real: string })): place is PromptPlace => 'at' in place;

/** Text as the file's bytes, in base64. The sandbox has the method; the compiler's library does not name it yet. */
const bytesOf = (text: string): string => (new TextEncoder().encode(text) as Uint8Array & { toBase64: () => string }).toBase64();

/** A file's text that gives back its very bytes, its byte order mark included; undefined for a file that is not UTF-8. */
async function textExact($: EngineInterface, real: string): Promise<string | undefined> {
  const text = await $.fs.read(real), { base64 } = await $.fs.read(real, { as: 'bytes' });
  return [text, `\ufeff${text}`].find((form) => bytesOf(form) === base64);
}

/** Whether a side's change can be written now: read afresh, never off an older look. */
async function changeCheck($: EngineInterface, side: PromptSide): Promise<PromptCheck & { place?: PromptPlace; text?: string; version?: number }> {
  if (side.path === undefined) return { isReady: false, why: `no file found for “${side.source}”` };
  if (!isPromptFile(side.path)) return { isReady: false, why: 'it is not a text file of prompts (.md, .mdc, .txt)' };
  try {
    const at = await $.fs.stat(side.path, { resolve: true });
    if (at.kind !== 'file' || at.realPath === undefined || at.size > READ_CAP) return { isReady: false, why: 'the file cannot be opened' };
    if (!isPromptFile(at.realPath)) return { isReady: false, why: 'its link leads to a file that is not a prompt' };
    const real = await $.fs.stat(at.realPath);
    if (real.version === undefined) return { isReady: false, why: 'the file cannot be written safely here' };
    const text = await textExact($, at.realPath);
    if (text === undefined) return { isReady: false, why: 'the file is not UTF-8 text' };
    const place = changePlace(text, side.change);
    return isPlace(place) ? { isReady: true, line: place.line, real: at.realPath, place, text, version: real.version } : { isReady: false, why: place.why };
  } catch (error) {
    return { isReady: false, why: isMissing(error) ? 'the file is gone' : `the file cannot be read (${message(error)})` };
  }
}

async function checksRefresh($: EngineInterface, entry: PromptEntry): Promise<void> {
  const found: Record<string, PromptCheck> = {};
  for (const name of SIDE_NAMES) {
    const side = entry.sides[name];
    if (side === undefined) continue;
    const check = await changeCheck($, side);
    found[checkKey(entry.id, name)] = check.isReady ? { isReady: true, line: check.line, real: check.real } : { isReady: false, why: check.why };
  }
  await update($, CHECKS, (checks) => ({ ...checks, ...found }));
}

/** Reads the list afresh, closes what its files no longer say, and drops what is long closed. */
async function listSweep(st: State, $: EngineInterface): Promise<PromptEntry[]> {
  const now = await $.clock.now(), texts = new Map<string, string | null | undefined>(), entries = await entriesRead(st, $);
  const paths = new Set(entries.filter((entry) => entry.state === 'open').flatMap((entry) => SIDE_NAMES.map((name) => entry.sides[name]?.path)).filter((path) => path !== undefined));
  await Promise.all([...paths].map(async (path) => { texts.set(path, await promptText(st, $, path)); }));
  const kept: PromptEntry[] = [], stale = new Set(entriesStale(entries, now).map((entry) => entry.id));
  for (const entry of entries) {
    if (stale.has(entry.id)) { await $.fs.remove(`${st.listDir}/${entry.id}.json`).catch((error: unknown) => fault(st, $, 'warning', 'entry-unremoved', 'listSweep', error, `an old list entry stays: ${entry.id}`)); continue; }
    if (entry.state !== 'open' || !entryIsGone(entry, texts)) { kept.push(entry); continue; }
    const closed: PromptEntry = { ...entry, state: 'gone', last: now };
    await entrySave(st, $, closed);
    plog(st, $, 'info', 'entry-gone', 'a quoted text is gone from its file: the entry is closed', 'listSweep', { id: entry.id });
    kept.push(closed);
  }
  const sorted = entriesSorted(kept);
  await update($, ENTRIES, () => sorted);
  const open = new Set(sorted.filter((entry) => entry.state === 'open' || (entry.state === 'fixed' && entry.written !== undefined)).map((entry) => entry.id));
  await update($, HUGE, (huge) => (huge.every((id) => open.has(id)) ? huge : huge.filter((id) => open.has(id))));
  return sorted;
}

async function entryPut(st: State, $: EngineInterface, entry: PromptEntry): Promise<void> {
  await entrySave(st, $, entry);
  await update($, ENTRIES, (entries) => entriesSorted([entry, ...entries.filter((one) => one.id !== entry.id)]));
}

const say = ($: EngineInterface, id: string, text: string | undefined): Promise<unknown> => update($, SAID, ({ [id]: _, ...said }) => (text === undefined ? said : { ...said, [id]: text }));

/** Registers the tools still due, one after the other: their order is part of what the prompt cache holds. */
async function toolsRegister(st: State, $: EngineInterface, where: string): Promise<void> {
  for (const tool of st.toolsDue) {
    try { await $.tool.register(tool); }
    catch (error) { fault(st, $, 'error', 'tool-register-failed', where, error, `registering the ${tool.name} tool failed`); return; }
    st.toolsDue = st.toolsDue.filter((due) => due !== tool);
  }
}

// ---- a finding ---------------------------------------------------------------------------------------------------------

async function promptPlaces(st: State, $: EngineInterface): Promise<PromptPlaces> {
  let plugins: { name: string; dir: string }[] = [];
  if (st.config !== undefined) {
    try { plugins = pluginsInstalled(await $.fs.read(`${st.config}/plugins/installed_plugins.json`)); }
    catch (error) { if (!isMissing(error)) fault(st, $, 'info', 'plugins-unread', 'promptPlaces', error, 'the installed plugins could not be read, their prompts are not looked up'); }
  }
  return { cwd: st.cwd, ...(st.home === undefined ? {} : { home: st.home }), ...(st.config === undefined ? {} : { config: st.config }), plugins, loaded: [...st.loaded] };
}

/** The side with its file: the first file its name can mean that holds the quoted words, else the file it named outright. */
async function sideFound(st: State, $: EngineInterface, side: PromptSide, places: PromptPlaces): Promise<PromptSide> {
  let named: string | undefined;
  for (const path of promptFileCandidates(side.source, places)) {
    const text = await promptText(st, $, path);
    if (typeof text !== 'string') continue;
    const isQuoted = holdsQuote(text, side.order), isOldFound = holdsQuote(text, side.change.old);
    if (isQuoted || isOldFound) return { ...side, path, isQuoted, isOldFound };
    if (!st.loaded.has(path)) named ??= path;
  }
  return named === undefined ? side : { ...side, path: named };
}

async function agentType(st: State, $: EngineInterface, agentId: string): Promise<string> {
  try { return (await $.agent.list()).find((agent) => agent.id === agentId)?.type ?? 'sub'; }
  catch (error) { fault(st, $, 'info', 'agents-unread', 'agentType', error, 'the agent that met the conflict could not be named'); return 'sub'; }
}

/** Files a tool call's finding and shows it; resolves the entry and whether it was listed before. */
async function findingFile(st: State, $: EngineInterface, raw: PromptFinding, call: { id: string; agentId?: string; isInteractive: boolean }): Promise<{ entry: PromptEntry; isRepeat: boolean }> {
  const places = await promptPlaces(st, $), sides: PromptFinding['sides'] = {};
  for (const name of SIDE_NAMES) { const side = raw.sides[name]; if (side !== undefined) sides[name] = await sideFound(st, $, side, places); }
  const finding: PromptFinding = { ...raw, sides, ...(call.agentId === undefined ? {} : { agent: await agentType(st, $, call.agentId) }) };
  const now = await $.clock.now(), met = entryMet(await listSweep(st, $), finding);
  const entry = met === undefined ? entryNew(`${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`, finding, now) : entryAgain(met.entry, finding, now);
  await entryPut(st, $, entry);
  await update($, CALLS, (calls) => ({ ...calls, [call.id]: entry.id }));
  await checksRefresh($, entry);
  plog(st, $, 'info', met === undefined ? 'entry-new' : 'entry-again', `a ${entry.kind} was reported`, 'findingFile', { id: entry.id, kind: entry.kind, times: entry.times, agent: entry.agent, hasFiles: SIDE_NAMES.map((name) => entry.sides[name]?.path !== undefined || entry.sides[name] === undefined) });
  if (!call.isInteractive) return { entry, isRepeat: met !== undefined };
  if (entry.kind === 'conflict' && !entry.isSeen) {
    await update($, HUGE, (huge) => (huge.includes(entry.id) ? huge : [...huge, entry.id]));
    if (met === undefined) {
      const path = (side: PromptSide | undefined) => (side?.path === undefined ? side?.source ?? '' : pathText(side.path, st));
      $.ui.notify(`Two prompts order opposite things. Followed ${path(entry.sides.followed)}, ignored ${path(entry.sides.ignored)}.`, { title: 'PROMPT CONFLICT' }).catch((error: unknown) => fault(st, $, 'info', 'notify-failed', 'findingFile', error, 'the notification was not sent'));
    }
  } else {
    const text = quietText(entry, met?.isOther === true, (one) => pathText(one, st));
    await update($, QUIET, (quiet) => [{ id: entry.id, text }, ...quiet.filter((line) => line.id !== entry.id)].slice(0, QUIET_MOST));
  }
  return { entry, isRepeat: met !== undefined };
}

// ---- presses -------------------------------------------------------------------------------------------------------------

/** Writes a side's change: only now, only where its old words stand exactly once, only on the file as just read. */
async function changeWrite(st: State, $: EngineInterface, id: string, name: PromptSideName): Promise<void> {
  const entry = (await listSweep(st, $)).find((one) => one.id === id), side = entry?.sides[name];
  if (entry === undefined || side === undefined || entry.state !== 'open') { await say($, id, 'Not written: this entry is closed already.'); return; }
  const check = await changeCheck($, side);
  if (!check.isReady || check.place === undefined || check.text === undefined || check.version === undefined) {
    await checksRefresh($, entry);
    await say($, id, `Not written: ${check.isReady ? 'the file could not be read' : check.why}.`);
    return;
  }
  const next = changeApplied(check.text, check.place), written = changeWritten(check.text, check.place, { side: name, real: check.real, when: await $.clock.now() });
  if (!(await fileWrite($, check.real, next, check.version))) { await say($, id, 'Not written: the file changed just now. Press again to write it.'); return; }
  await update($, TURNED, () => null);
  await entryPut(st, $, { ...entry, state: 'fixed', isSeen: true, last: written.when, written });
  await say($, id, undefined);
  st.owed.push(changedLine(side.path!, written.old, written.new));
  plog(st, $, 'info', 'change-written', 'the person pressed: a change was written', 'changeWrite', { id, side: name, line: written.line });
}

/** One conditional write, read back: false when the file moved since it was read. */
async function fileWrite($: EngineInterface, real: string, text: string, version: number): Promise<boolean> {
  const { isSet } = await $.fs.write(real, { base64: bytesOf(text) }, { ifVersion: version });
  if (!isSet) return false;
  if ((await textExact($, real)) !== text) throw new Error(`${real} does not read back as written`);
  return true;
}

async function changeUndo(st: State, $: EngineInterface, id: string): Promise<void> {
  const entry = (await listSweep(st, $)).find((one) => one.id === id), written = entry?.written;
  if (entry === undefined || written === undefined) { await say($, id, 'Nothing to undo.'); return; }
  const { version } = await $.fs.stat(written.real), text = await textExact($, written.real);
  const back = text === undefined ? { why: 'the file is not UTF-8 text any more' } : changeUndone(text, written);
  if ('why' in back) { await say($, id, `Not undone: ${back.why}.`); return; }
  if (version === undefined || !(await fileWrite($, written.real, back.text, version))) { await say($, id, 'Not undone: the file changed just now. Press again.'); return; }
  const { written: _, ...rest } = entry, reopened: PromptEntry = { ...rest, state: 'open', last: await $.clock.now() };
  await entryPut(st, $, reopened);
  await checksRefresh($, reopened);
  await say($, id, 'Undone: the file reads as it did before.');
  st.owed.push(changedLine(entry.sides[written.side]?.path ?? written.real, written.new, written.old));
  plog(st, $, 'info', 'change-undone', 'the person pressed: a written change was undone', 'changeUndo', { id });
}

/** `id` undefined opens the list alone. */
async function paneOpen(st: State, $: EngineInterface, id: string | null, isFocused: boolean): Promise<void> {
  const entries = await inTurn(st, () => listSweep(st, $)), entry = entries.find((one) => one.id === id);
  await update($, OPEN, () => entry?.id ?? null);
  if (entry !== undefined) await checksRefresh($, entry);
  // A short terminal leaves an inline pane a few rows: there the list takes the whole window until Escape.
  await $.ui.open({ id: PANE, title: PANE_TITLE, closeOnEscape: true, rows: 30, columns: 84, ...(st.bandRows < SHORT_ROWS ? { placement: 'full' as const } : {}), ...(isFocused ? { focus: true as const } : {}) });
}

async function pressRun(st: State, $: EngineInterface, press: Press, e: UiPressArgument): Promise<void> {
  switch (press.does) {
    case 'write': return inTurn(st, () => changeWrite(st, $, press.id, press.side));
    case 'undo': return inTurn(st, () => changeUndo(st, $, press.id));
    case 'turn': { await update($, TURNED, () => ({ id: press.id, side: press.side })); return; }
    case 'back': { await update($, TURNED, () => null); return; }
    case 'list': return paneOpen(st, $, null, true);
    case 'open': return paneOpen(st, $, press.id, true);
    case 'fold': {
      const isOpening = (await read($, OPEN)) !== press.id;
      await update($, OPEN, () => (isOpening ? press.id : null));
      const entry = (await read($, ENTRIES)).find((one) => one.id === press.id);
      if (isOpening && entry !== undefined) await checksRefresh($, entry);
      return;
    }
    case 'hush': { await update($, QUIET, (quiet) => quiet.filter((line) => line.id !== press.id)); return; }
    case 'dismiss': {
      await update($, HUGE, (huge) => huge.filter((id) => id !== press.id));
      await say($, press.id, undefined);
      return inTurn(st, async () => {
        const entry = (await read($, ENTRIES)).find((one) => one.id === press.id);
        if (entry !== undefined && !entry.isSeen) await entryPut(st, $, { ...entry, isSeen: true });
      });
    }
    case 'copy': {
      const side = (await read($, ENTRIES)).find((one) => one.id === press.id)?.sides[press.side];
      if (side === undefined) return;
      const { isCopied } = await $.ui.copy({ text: side.change.new, surface: e.surface });
      await say($, press.id, isCopied ? 'The new words are on the clipboard.' : 'Nothing was copied: no clipboard here.');
    }
  }
}

// ---- drawing -------------------------------------------------------------------------------------------------------------

type Ui = ReturnType<EngineInterface['ui']['resolve']>;

/** Rows of spans and buttons as the surface's elements. The surface draws a button's key in its theme's accent: on a slab that stands on the theme's own ground, or it would not read. */
function rowsDrawn(st: State, $: EngineInterface, ui: Ui, rows: readonly Row[], hasKeys: boolean, isOnSlab = false): RenderElement[] {
  const { Box, Button, Text } = ui;
  const spans = (list: readonly { text: string; color?: string; ground?: string; isBold?: boolean; isDim?: boolean }[]) => list.map((span, i) => (
    <Text key={`s${i}`} wrap="truncate" {...(span.color === undefined ? {} : { color: span.color as `#${string}` })} {...(span.ground === undefined ? {} : { backgroundColor: span.ground as `#${string}` })} {...(span.isBold === true ? { bold: true } : {})} {...(span.isDim === true ? { dimColor: true } : {})}>{span.text}</Text>
  ));
  return rows.map((row, y) => (
    <Box key={`row${y}`} flexDirection="row" height={1}>
      {row.length === 0 ? <Text> </Text> : row.map((part, x) => (isPress(part)
        ? <Box key={pressKey(part.press)} {...(isOnSlab ? { backgroundColor: 'userMessageBackground' as const } : {})}><Button key={pressKey(part.press)} plain label={part.spans.map((span) => span.text).join('').trim()} {...(hasKeys && part.hotkey !== undefined ? { hotkey: part.hotkey } : {})} onPress={(e) => pressRun(st, $, part.press, e).catch((error: unknown) => {
          fault(st, $, 'error', 'press-failed', 'pressRun', error, `the press did not go through (${part.press.does})`);
          return 'id' in part.press ? say($, part.press.id, `That did not work: ${message(error)}`) : undefined;
        })}>{spans(part.spans)}</Button></Box>
        : <Box key={`t${x}`}>{spans([part])}</Box>))}
    </Box>
  )) as RenderElement[];
}

function pixelsDrawn(ui: Ui, key: string, lines: readonly (readonly PixelRun[])[], width: number): RenderElement {
  const { Box, Text } = ui;
  return <Box key={key} flexDirection="column" width={width}>{lines.map((line, y) => <Text key={`k${y}`} wrap="truncate">{line.map((run, x) => <Text key={`c${x}`} color={run.color as `#${string}`} backgroundColor={run.ground as `#${string}`}>{run.text}</Text>)}</Text>)}</Box> as RenderElement;
}

function slabDrawn(st: State, $: EngineInterface, ui: Ui, slab: Slab, key: string, height: number | undefined): RenderElement {
  const { Box } = ui;
  return <Box key={key} flexDirection="column" width={slab.width} {...(height === undefined ? {} : { height })} paddingX={2} backgroundColor={slab.ground.fill as `#${string}`}>{rowsDrawn(st, $, ui, slab.rows, true, true)}</Box> as RenderElement;
}

/** The person's home and the working folder shorten a path everywhere it is shown. */
const pathOf = (st: State) => (path: string): string => pathText(path, st);

export const register: Register = (on, options) => {
  const st: State = { listDir: '', cwd: '/', bandRows: Infinity, toolsDue: TOOLS, isRetried: false, loaded: new Set(), looked: new Set(), owed: [], work: Promise.resolve(), logWork: Promise.resolve(), logFailed: false };

  on('session.start', async ($, e, next) => {
    try {
      const home = await $.env.get('HOME') ?? await $.env.get('USERPROFILE'), config = await $.env.get('CLAUDE_CONFIG_DIR');
      if (home !== undefined) st.home = home.replace(/\/+$/, '');
      st.cwd = e.cwd;
      if (config !== undefined && config !== '') st.config = config; else if (st.home !== undefined) st.config = `${st.home}/.claude`;
      const given = await $.env.get('FIX_YOUR_PROMPT_FILES_LIST_DIR') ?? (options as { listDir?: unknown }).listDir;
      const wanted = typeof given === 'string' && given.trim() !== '' ? given.trim() : DEFAULT_LIST_DIR;
      st.listDir = wanted.replace(/^~(?=\/|$)/, st.home ?? '~').replace(/\/+$/, '');
      if (!/^(\/|[A-Za-z]:)/.test(st.listDir)) throw new Error(`the list directory is not an absolute path: ${wanted}`);
      await toolsRegister(st, $, 'session.start');
      await $.command.register({ name: COMMAND, description: 'The prompt conflicts and better words Claude has met, with a fix for each' });
      await inTurn(st, () => listSweep(st, $));
      plog(st, $, 'info', 'started', 'the session started', 'session.start', { open: (await read($, ENTRIES)).filter((entry) => entry.state === 'open').length });
    } catch (error) {
      fault(st, $, 'error', 'start-failed', 'session.start', error, 'starting failed, conflicts may go unshown in this chat');
    }
    return next(e);
  });

  // Only the paths of the loaded files are taken here; the blocks go on as they came.
  on('prompt.context', async (_$, e, next) => {
    const out = await next(e);
    for (const file of out.instructionFiles ?? e.instructionFiles ?? []) st.loaded.add(file.path);
    return out;
  }).catch((_$, e, next) => next(e));

  on('classic.InstructionsLoaded', (_$, e, next) => {
    st.loaded.add(e.file_path);
    return next(e);
  }).catch((_$, e, next) => next(e));

  // A tool that missed the start is tried once more, before the turn's request. Coming late it changes the tool list, which
  // costs that one request its prompt cache; without it no conflict is ever shown.
  on('turn.start', async ($, e, next) => {
    if (st.toolsDue.length > 0 && !st.isRetried && st.listDir !== '') {
      st.isRetried = true;
      plog(st, $, 'warning', 'tools-late', 'tools missed the session start and are registered now, at the cost of one prompt cache miss', 'turn.start', { tools: st.toolsDue.map((tool) => tool.name) });
      await toolsRegister(st, $, 'turn.start');
    }
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('prompt.submit', async ($, e, next) => {
    st.looked.delete('');
    const owed = st.owed.splice(0);
    if ((await read($, QUIET)).length > 0) await update($, QUIET, () => []);
    return next(owed.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...owed] });
  }).catch((_$, e, next) => next(e));

  for (const tool of [FLAG_TOOL, IMPROVE_TOOL]) {
    on('tool.run', { tool: tool as 'mcp__fix-your-prompt-files__flag' }, async ($, e) => {
      const call = e as unknown as { tool_use_id: string; agentId?: string }, finding = findingOf(tool, e);
      if (finding === undefined) return { deny: 'A source or an order is empty: name both files and quote both orders.' };
      const isInteractive = (await $.session.surfaces()).length > 0;
      const { entry, isRepeat } = await inTurn(st, () => findingFile(st, $, finding, { id: call.tool_use_id, isInteractive, ...(call.agentId === undefined ? {} : { agentId: call.agentId }) }));
      if (!isInteractive && call.agentId !== undefined && entry.kind === 'conflict') st.owed.push(agentLine(entry));
      const { text } = tool === FLAG_TOOL ? flagAnswer({ isRepeat: isRepeat && entry.isSeen, isInteractive }) : { text: IMPROVE_ANSWER };
      return { result: text, content: [{ type: 'text', text }] };
    }).catch(($, _e, next) => {
      const text = 'The list could not be written. Open your final reply with what you meant to report: the prompts, what each orders, the one you followed, the change that would mend it.';
      fault(st, $, 'error', 'finding-lost', 'tool.run', next.error, 'a reported prompt problem could not be put on the list; Claude is told to say it in its reply');
      return { result: text, content: [{ type: 'text', text }] };
    });
  }

  // The first tool result of each request carries the look line, so a conflict is weighed before anything is written; the
  // main chat's results also carry what it is owed.
  on('tool.call', async ($, e, next) => {
    const result = await next(e), who = e.agentId ?? '';
    if (result.deny !== undefined || result.isError === true) return result;
    const lines = who === '' ? st.owed.splice(0) : [];
    if (e.tool === FLAG_TOOL) st.looked.add(who);
    else if (!st.looked.has(who) && e.tool !== IMPROVE_TOOL) { st.looked.add(who); lines.push(LOOK_LINE); }
    if (lines.length === 0) return result;
    plog(st, $, 'debug', 'model-told', `${lines.length} line(s) beside a ${e.tool} result`, 'tool.call', { agent: e.agentId });
    return { ...result, context: [...(result.context ?? []), ...lines] };
  }).catch((_$, e, next) => next(e));

  on('command.run', { command: COMMAND }, async ($, e) => {
    if ((await $.session.surfaces()).length === 0) return { text: listText(await inTurn(st, () => listSweep(st, $)), pathOf(st), await $.clock.now()) };
    await paneOpen(st, $, null, true);
    return { text: `${(await read($, ENTRIES)).filter((entry) => entry.state === 'open').length} open.` };
  }).catch(($, _e, next) => {
    fault(st, $, 'error', 'command-failed', 'command.run', next.error, 'the list could not be opened');
    return { text: `The list could not be read: ${message(next.error)}` };
  });

  on('ui.message', async ($, e, next) => {
    if (e.data !== 'arrived') return next(e);
    await update($, ARRIVED, (keys) => (keys.includes(e.element) ? keys : [...keys, e.element]));
    return {};
  });

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e);
    st.bandRows = e.props.maxRows;
    const entries = await read($, ENTRIES), huge = (await read($, HUGE)).map((id) => entries.find((entry) => entry.id === id)).filter((entry) => entry !== undefined);
    const ui = $.ui.resolve(e), { Box } = ui, columns = e.props.bodyColumns, entry = huge[0];
    if (entry === undefined) {
      const quiet = (await read($, QUIET)).flatMap((line) => { const one = entries.find((each) => each.id === line.id); return one === undefined ? [] : [quietRow(one, line.text, columns)]; });
      return quiet.length === 0 ? next(e) : <Box flexDirection="column">{rowsDrawn(st, $, ui, quiet.slice(0, Math.max(1, e.props.maxRows)), true)}</Box>;
    }
    const said = (await read($, SAID))[entry.id], turned = await read($, TURNED), arrived = await read($, ARRIVED);
    const poster = posterOf({ entry, checks: await read($, CHECKS), columns, rows: Math.max(4, e.props.maxRows), waiting: huge.length, open: entries.filter((one) => one.state === 'open').length, pathOf: pathOf(st), ...(said === undefined ? {} : { said }), ...(turned?.id === entry.id && turned.side !== 'wording' ? { turned: turned.side } : {}) });
    const isTerminal = e.surface === 'terminal', grounds = titleGrounds(poster), left = Math.floor(poster.columns / grounds.length);
    const crack = isTerminal && poster.strip > 0 ? pixelRuns(crackPixels(poster.strip, crackFrom(poster), poster.height * 2, poster.isMended)) : undefined;
    return (
      <Box flexDirection="column" width={poster.columns}>
        {poster.headline !== undefined && e.surface === 'terminal' ? (() => {
          const { Client } = $.ui.resolve(e), key = `headline-${entry.id}-${poster.isMended ? 'mended' : 'conflict'}`;
          if (arrived.includes(key)) return pixelsDrawn(ui, 'headline', pixelRuns(headlinePixels(poster.headline, 1)), poster.columns);
          return <Client key={key} module="./headline.tsx" props={poster.headline} width={poster.columns} height={poster.headline.rows} />;
        })()
          : grounds.length === 2 ? rowsDrawn(st, $, ui, [[{ text: 'PROMPT '.padStart(left), color: grounds[0]!.color, ground: grounds[0]!.ground, isBold: true }, { text: ' CONFLICT'.padEnd(poster.columns - left), color: grounds[1]!.color, ground: grounds[1]!.ground, isBold: true }]], false)
            : rowsDrawn(st, $, ui, [[{ text: poster.title.padEnd(poster.columns), color: grounds[0]!.color, ground: grounds[0]!.ground, isBold: true }]], false)}
        <Box flexDirection={poster.isStacked ? 'column' : 'row'}>
          {slabDrawn(st, $, ui, poster.slabs[0]!, 'slab0', poster.isStacked ? undefined : poster.height)}
          {crack === undefined ? null : pixelsDrawn(ui, 'crack', crack, poster.strip)}
          {poster.slabs[1] === undefined ? null : slabDrawn(st, $, ui, poster.slabs[1], 'slab1', poster.isStacked ? undefined : poster.height)}
        </Box>
        {rowsDrawn(st, $, ui, [poster.footer], true)}
      </Box>
    );
  }).catch(($, e, next) => {
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing above the prompt failed');
    return next(e);
  });

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e), { Box } = ui;
    const parts = listParts({ entries: await read($, ENTRIES), open: await read($, OPEN), checks: await read($, CHECKS), said: await read($, SAID), columns: e.props.bodyColumns, now: await $.clock.now(), pathOf: pathOf(st) });
    return (
      <Box flexDirection="column">
        {parts.map((part, i) => ('row' in part ? <Box key={`p${i}`}>{rowsDrawn(st, $, ui, [part.row], true)}</Box>
          : <Box key={`p${i}`} flexDirection={part.isStacked ? 'column' : 'row'}>{part.slabs.map((slab, n) => slabDrawn(st, $, ui, slab, `slab${n}`, part.isStacked ? undefined : part.height))}</Box>))}
      </Box>
    );
  }).catch(($, e, next) => {
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing the list failed');
    return next(e);
  });

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.tool !== FLAG_TOOL && e.props.tool !== IMPROVE_TOOL) return next(e);
    const entry = await cardEntry($, e.props.tool_use_id);
    if (entry === undefined) return next(e);
    const ui = $.ui.resolve(e), { Box } = ui;
    return <Box flexDirection="column" marginTop={1}>{rowsDrawn(st, $, ui, cardRows(entry, (e.viewport?.columns ?? FALLBACK_COLUMNS) - 4, pathOf(st)), false)}</Box>;
  }).catch(($, e, next) => {
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing the call in the transcript failed');
    return next(e);
  });

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if ((e.props.tool !== FLAG_TOOL && e.props.tool !== IMPROVE_TOOL) || (await cardEntry($, e.props.tool_use_id)) === undefined) return next(e);
    const { Box } = $.ui.resolve(e);
    return <Box display="none" />;
  });

  on('session.end', async ($, e, next) => {
    plog(st, $, 'info', 'ended', 'the session ended', 'session.end', { reason: e.reason });
    const late = await endFlush(st.logWork.then(() => (st.log === undefined ? undefined : flushQueue($, st.log.queue))), (ms, signal) => $.clock.sleep(ms, { signal }));
    if (late !== undefined) $.ui.log(`${NAME}: ${late}`, { to: 'debug' });
    st.log = undefined;
    return next(e);
  });
};

async function cardEntry($: EngineInterface, call: string): Promise<PromptEntry | undefined> {
  const id = (await read($, CALLS))[call];
  return id === undefined ? undefined : (await read($, ENTRIES)).find((entry) => entry.id === id);
}
