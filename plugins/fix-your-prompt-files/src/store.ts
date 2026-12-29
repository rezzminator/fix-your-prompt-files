import type { PromptEntry } from '../contract';
import { entryParse } from './entries';

// The list on disk, which every chat on the machine shares. Every change to an entry goes through `entryChange`: read
// with its version, change what stands on disk now, write only while it still stands so.

/** The file system as these modules use it; the hooks module hands in the engine's. */
export type Files = {
  stat: (path: string, options?: { resolve: true }) => Promise<{ kind: string; size: number; mtimeMs?: number; version?: number; realPath?: string }>;
  list: (dir: string) => Promise<readonly { name: string; kind: string }[]>;
  read: (path: string) => Promise<string>;
  readBytes: (path: string) => Promise<Uint8Array>;
  write: (path: string, data: string | Uint8Array) => Promise<unknown>;
  /** Writes only while the file stands at `version` (0: only while absent); false when it did not. */
  writeIf: (path: string, data: string | Uint8Array, version: number) => Promise<boolean>;
  remove: (path: string) => Promise<unknown>;
  removeIf: (path: string, version: number) => Promise<boolean>;
};

/** Tries before an entry that keeps changing is given up on. */
const TRIES = 5;

export function message(error: unknown): string {
  if (error instanceof Error) return error.message;
  const failure = typeof error === 'object' && error !== null ? (error as { kind?: unknown; message?: unknown }) : {};
  return String(failure.message ?? failure.kind ?? error);
}
export const isMissing = (error: unknown): boolean => /ENOENT|ENOTDIR/.test(message(error));
/** A failure that ends by itself: the same call may work a moment later. */
export const isPassing = (error: unknown): boolean => /EAGAIN|EBUSY|EINTR|EMFILE|ENFILE|ETIMEDOUT/.test(message(error));

export const entryPath = (dir: string, id: string): string => `${dir}/${id}.json`;
/** A prompt file's bytes from before the last change to it, kept as long as the entry. */
export const backupPath = (dir: string, id: string): string => `${dir}/${id}.backup`;

/** The entry as it stands on disk, with the version it stands at; version 0 when it is absent. Rejects when it cannot be read. */
export async function entryRead(files: Files, dir: string, id: string): Promise<{ entry?: PromptEntry; version: number }> {
  const path = entryPath(dir, id);
  let version: number | undefined, text: string;
  try {
    // The stat first: a write between the two is then a miss, never a lost change.
    version = (await files.stat(path)).version;
    text = await files.read(path);
  } catch (error) {
    if (isMissing(error)) return { version: 0 };
    throw error;
  }
  const entry = entryParse(text);
  if (version === undefined || entry === undefined || entry.id !== id) throw new Error(`the list entry ${id} cannot be read`);
  return { entry, version };
}

/**
 * Changes one entry. `apply` gets what stands on disk and answers the entry to save, null to remove it, or undefined to
 * leave it; it runs again on every retry. Resolves to what stands afterwards.
 */
export async function entryChange(files: Files, dir: string, id: string, apply: (entry: PromptEntry | undefined) => PromptEntry | null | undefined): Promise<PromptEntry | undefined> {
  let failed: unknown;
  for (let tried = 0; tried < TRIES; tried += 1) {
    let found: Awaited<ReturnType<typeof entryRead>>;
    // A reader can find a file part written: read it again.
    try { found = await entryRead(files, dir, id); }
    catch (error) { failed = error; continue; }
    const next = apply(found.entry);
    if (next === undefined) return found.entry;
    if (next === null) {
      if (found.version === 0 || (await files.removeIf(entryPath(dir, id), found.version))) return undefined;
    } else if (await files.writeIf(entryPath(dir, id), `${JSON.stringify(next, null, 2)}\n`, found.version)) return next;
    failed = new Error(`the list entry ${id} kept changing and was not saved`);
  }
  throw failed;
}

/** Every entry on disk, and the ids of the files that are not one. */
export async function entriesRead(files: Files, dir: string, report: (id: string, error: unknown) => void): Promise<{ entries: PromptEntry[]; unread: string[] }> {
  let names: string[];
  try { names = (await files.list(dir)).filter((file) => file.kind === 'file' && file.name.endsWith('.json')).map((file) => file.name); }
  catch (error) {
    if (isMissing(error)) return { entries: [], unread: [] };
    throw error;
  }
  const unread: string[] = [];
  const read = await Promise.all(names.map(async (name) => {
    const id = name.slice(0, -'.json'.length);
    try { return (await entryRead(files, dir, id)).entry; }
    catch (error) {
      unread.push(id);
      report(id, error);
      return undefined;
    }
  }));
  return { entries: read.filter((entry) => entry !== undefined), unread };
}
