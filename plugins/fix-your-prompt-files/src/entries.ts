import type { PromptEntry, PromptSide, PromptSideName } from '../contract';

// The list every chat on the machine shares, one JSON file an entry: what an entry is, when a finding is one already
// listed, and when an entry closes.

/** Closed entries older than this leave the list, and only so many are kept at all. */
const CLOSED_KEPT_MS = 30 * 24 * 3600 * 1000;
export const ENTRIES_CAP = 500;
/** Two quotes are of one order when this share of the shorter one's words stands in the other. */
const SAME_SHARE = 0.5;

/** What one tool call reports, its files looked up. */
export type PromptFinding = Pick<PromptEntry, 'kind' | 'why' | 'sides' | 'agent'>;

export const SIDE_NAMES: readonly PromptSideName[] = ['followed', 'ignored', 'wording'];

const wordsOf = (side: PromptSide): Set<string> => new Set(`${side.isQuoted ? side.order : ''} ${side.change.old}`.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

function isSameSide(a: PromptSide | undefined, b: PromptSide | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.path !== b.path) return false;
  const x = wordsOf(a), y = wordsOf(b), least = Math.min(x.size, y.size);
  return least > 0 && [...x].filter((word) => y.has(word)).length / least >= SAME_SHARE;
}

/** The open entry a finding meets again, and whether the chat followed the other prompt this time. */
export function entryMet(entries: readonly PromptEntry[], finding: PromptFinding): { entry: PromptEntry; isOther: boolean } | undefined {
  for (const entry of entries) {
    if (entry.state !== 'open' || entry.kind !== finding.kind) continue;
    const a = entry.sides, b = finding.sides;
    if (finding.kind === 'wording') { if (isSameSide(a.wording, b.wording)) return { entry, isOther: false }; continue; }
    if (isSameSide(a.followed, b.followed) && isSameSide(a.ignored, b.ignored)) return { entry, isOther: false };
    if (isSameSide(a.followed, b.ignored) && isSameSide(a.ignored, b.followed)) return { entry, isOther: true };
  }
  return undefined;
}

export const entryNew = (id: string, finding: PromptFinding, now: number): PromptEntry => ({ version: 1, id, ...finding, first: now, last: now, times: 1, isSeen: false, state: 'open' });

/** The entry met again: this chat's words are the newest reading of the files, so they replace the old ones. */
export function entryAgain(entry: PromptEntry, finding: PromptFinding, now: number): PromptEntry {
  const { agent: _, ...rest } = entry;
  return { ...rest, ...finding, last: now, times: entry.times + 1 };
}

/** A file's text as last looked at: null when the file is gone, undefined when it could not be read. */
export type PromptTexts = ReadonlyMap<string, string | null | undefined>;

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether quoted words stand in a text, however its lines are broken. */
export const holdsQuote = (text: string, quote: string): boolean => flat(quote) !== '' && flat(text).includes(flat(quote));

/** An open entry closes when a quoted text is gone from its file, or the file is. A file that could not be read closes nothing. */
export function entryIsGone(entry: PromptEntry, texts: PromptTexts): boolean {
  return SIDE_NAMES.some((name) => {
    const side = entry.sides[name];
    if (side?.path === undefined) return false;
    const text = texts.get(side.path);
    if (text === undefined) return false;
    return text === null || (side.isQuoted && !holdsQuote(text, side.order)) || (side.isOldFound && !holdsQuote(text, side.change.old));
  });
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isSide = (value: unknown): boolean => {
  const side = value as PromptSide | null;
  return typeof side === 'object' && side !== null && isText(side.source) && isText(side.order) && (side.path === undefined || isText(side.path)) && isText(side.change?.old) && isText(side.change?.new);
};

/** An entry off its file's text; undefined for a text this version does not know. */
export function entryParse(text: string): PromptEntry | undefined {
  let entry: PromptEntry;
  try { entry = JSON.parse(text) as PromptEntry; }
  catch { return undefined; }
  if (typeof entry !== 'object' || entry === null || entry.version !== 1 || !/^[\w-]{1,64}$/.test(entry.id)) return undefined;
  if (typeof entry.sides !== 'object' || entry.sides === null || !['open', 'fixed', 'gone'].includes(entry.state)) return undefined;
  const wanted: PromptSideName[] = entry.kind === 'conflict' ? ['followed', 'ignored'] : entry.kind === 'wording' ? ['wording'] : [];
  if (wanted.length === 0 || !wanted.every((name) => isSide(entry.sides[name]))) return undefined;
  return [entry.first, entry.last, entry.times].every(Number.isFinite) && isText(entry.why) ? entry : undefined;
}

/** Newest first, the open ones above the closed. */
export const entriesSorted = (entries: readonly PromptEntry[]): PromptEntry[] =>
  [...entries].sort((a, b) => Number(b.state === 'open') - Number(a.state === 'open') || b.last - a.last);

/** The entries that leave the list: closed long ago, or past the cap, oldest closed first. */
export function entriesStale(entries: readonly PromptEntry[], now: number): PromptEntry[] {
  const sorted = entriesSorted(entries);
  return sorted.filter((entry, at) => at >= ENTRIES_CAP || (entry.state !== 'open' && now - entry.last > CLOSED_KEPT_MS));
}
