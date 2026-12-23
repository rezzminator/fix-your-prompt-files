import type { PromptEntry } from '../contract';
import { entrySettle, READ_CAP, type Report } from './apply';
import { writtenState } from './change';
import { entriesSorted, entriesStale, entryIsGone, SIDE_NAMES } from './entries';
import { backupPath, entriesRead, entryChange, isMissing, type Files } from './store';

// The list read afresh: half-done writes settled, entries whose files no longer say it closed, a fix whose old words are
// back opened again, and what is long closed dropped. Each change applies to the entry as it stands on disk.

/** A prompt file's text: null when it is gone, undefined when it could not be read. */
export async function promptText(files: Files, path: string, report: Report): Promise<string | null | undefined> {
  try {
    const { size, kind } = await files.stat(path);
    if (kind !== 'file' || size > READ_CAP) return undefined;
    return await files.read(path);
  } catch (error) {
    if (isMissing(error)) return null;
    report('info', 'prompt-unread', `the prompt file ${path} could not be read`, error);
    return undefined;
  }
}

async function entrySwept(files: Files, dir: string, entry: PromptEntry, texts: ReadonlyMap<string, string | null | undefined>, now: number, report: Report): Promise<PromptEntry | undefined> {
  if (entry.pending !== undefined) return (await entrySettle(files, dir, entry, now, report)).entry;
  if (entry.state === 'open') {
    if (!entryIsGone(entry, texts)) return entry;
    const closed = await entryChange(files, dir, entry.id, (disk) => (disk?.state === 'open' && disk.pending === undefined && entryIsGone(disk, texts) ? { ...disk, state: 'gone', last: now } : undefined));
    if (closed?.state === 'gone') report('info', 'entry-gone', `a quoted text is gone from its file: the entry ${entry.id} is closed`);
    return closed;
  }
  const written = entry.state === 'fixed' ? entry.written : undefined;
  const text = written === undefined ? undefined : texts.get(written.real);
  if (written === undefined || text === undefined) return entry;
  const stands = text === null ? 'moved' : writtenState(text, written);
  if ((stands === 'stands' && entry.moved !== true) || (stands === 'moved' && entry.moved === true)) return entry;
  return entryChange(files, dir, entry.id, (disk) => {
    if (disk?.state !== 'fixed' || disk.pending !== undefined || disk.written?.when !== written.when) return undefined;
    const { moved: _, ...rest } = disk;
    if (stands === 'moved') return { ...rest, moved: true };
    if (stands === 'stands') return rest;
    const { written: __, ...open } = rest;
    return { ...open, state: 'open', last: now };
  });
}

/** `previous` is the list as last shown: an entry that cannot be read now keeps what it showed. */
export async function listSweep(files: Files, dir: string, previous: readonly PromptEntry[], now: number, report: Report): Promise<{ entries: PromptEntry[]; unread: number }> {
  const read = await entriesRead(files, dir, (id, error) => report('warning', 'entry-unread', `the list entry ${id} could not be read and is left alone`, error));
  const paths = new Set(read.entries.flatMap((entry) => (entry.state === 'open' ? SIDE_NAMES.map((name) => entry.sides[name]?.path) : [entry.written?.real])).filter((path) => path !== undefined));
  const texts = new Map(await Promise.all([...paths].map(async (path) => [path, await promptText(files, path, report)] as const)));
  const kept: PromptEntry[] = previous.filter((entry) => read.unread.includes(entry.id));
  const stale = new Set(entriesStale(read.entries, now).filter((entry) => entry.pending === undefined).map((entry) => entry.id));
  // One entry that cannot be changed is reported and left as read: the rest of the list goes on.
  for (const entry of read.entries) {
    try {
      if (stale.has(entry.id)) {
        const stays = await entryChange(files, dir, entry.id, (disk) => (disk !== undefined && disk.pending === undefined && disk.last === entry.last && disk.state === entry.state ? null : undefined));
        if (stays !== undefined) kept.push(stays);
        else await files.remove(backupPath(dir, entry.id)).catch((error: unknown) => { if (!isMissing(error)) report('warning', 'backup-unremoved', `an old backup stays: ${entry.id}`, error); });
        continue;
      }
      const swept = await entrySwept(files, dir, entry, texts, now, report);
      if (swept !== undefined) kept.push(swept);
    } catch (error) {
      report('warning', 'entry-unswept', `the list entry ${entry.id} could not be changed and is left as it was`, error);
      kept.push(entry);
    }
  }
  return { entries: entriesSorted(kept), unread: read.unread.length };
}
