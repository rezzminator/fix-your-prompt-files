import type { PromptEntry, PromptIdea, PromptPending, PromptSide, PromptSideName, PromptWritten } from '../contract';

// The list every chat on the machine shares, one JSON file an entry: what an entry is, when a finding is one already
// listed, and when an entry closes.

/** Closed entries older than this leave the list, and only so many are kept at all. */
const CLOSED_KEPT_MS = 30 * 24 * 3600 * 1000;
export const ENTRIES_CAP = 500;

/** What one tool call reports, its files looked up. */
export type PromptFinding = Pick<PromptEntry, 'kind' | 'why' | 'sides' | 'agent'>;

export const SIDE_NAMES: readonly PromptSideName[] = ['followed', 'ignored', 'wording'];

/** A text's words alone: no case, punctuation or line breaks. */
const wordsOf = (text: string): string => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

/** Two quotes of one order: the same words, or the one inside the other. */
function isSameQuote(a: string, b: string): boolean {
  const x = ` ${wordsOf(a)} `, y = ` ${wordsOf(b)} `;
  return x.trim() !== '' && y.trim() !== '' && (x.includes(y) || y.includes(x));
}

/** The same file and the same order. Showing one conflict twice is better than writing one over another. A wording's
 * `order` is the model's own account, so there the quoted old words tell it, else the change it asks for. */
function isSameSide(a: PromptSide | undefined, b: PromptSide | undefined, kind: PromptEntry['kind']): boolean {
  if (a === undefined || b === undefined) return false;
  const file = a.real ?? a.path;
  if (file !== (b.real ?? b.path)) return false;
  if (file === undefined && wordsOf(a.source) !== wordsOf(b.source)) return false;
  return kind === 'wording' && a.change.old !== '' && b.change.old !== '' ? isSameQuote(a.change.old, b.change.old) : isSameQuote(a.idea?.change ?? a.order, b.idea?.change ?? b.order);
}

/** The fewest words of an order with no file that tell it inside a longer one: fewer stand in many orders. */
const PART_WORDS = 6;

/** One order with no file, whatever named it: a sentence built into Claude Code or a tool is one cause, met against any prompt. */
function isSameUnfiled(a: PromptSide, b: PromptSide): boolean {
  if ((a.real ?? a.path) !== undefined || (b.real ?? b.path) !== undefined || !isSameQuote(a.order, b.order)) return false;
  const x = wordsOf(a.order), y = wordsOf(b.order);
  return x === y || Math.min(x.split(' ').length, y.split(' ').length) >= PART_WORDS;
}

/** The entry a finding meets again, open or handed to Claude and so not fixed yet, and whether the chat followed the other prompt this time. */
export function entryMet(entries: readonly PromptEntry[], finding: PromptFinding): { entry: PromptEntry; isOther: boolean } | undefined {
  for (const entry of entries) {
    if ((entry.state !== 'open' && entry.state !== 'handed') || entry.kind !== finding.kind) continue;
    const a = entry.sides, b = finding.sides;
    if (finding.kind === 'wording') { if (isSameSide(a.wording, b.wording, 'wording')) return { entry, isOther: false }; continue; }
    if (isSameSide(a.followed, b.followed, 'conflict') && isSameSide(a.ignored, b.ignored, 'conflict')) return { entry, isOther: false };
    if (isSameSide(a.followed, b.ignored, 'conflict') && isSameSide(a.ignored, b.followed, 'conflict')) return { entry, isOther: true };
    if (isSameUnfiled(a.ignored!, b.ignored!)) return { entry, isOther: false };
  }
  return undefined;
}

export const entryNew = (id: string, finding: PromptFinding, now: number): PromptEntry => ({ version: 1, id, ...finding, first: now, last: now, times: 1, isSeen: false, state: 'open' });

/** The entry met again: this chat's words are the newest reading of the files, so they replace the old ones. */
export function entryAgain(entry: PromptEntry, finding: PromptFinding, now: number): PromptEntry {
  const { agent: _, ...rest } = entry;
  return { ...rest, ...finding, state: 'open', last: now, times: entry.times + 1 };
}

/** A suggestion that quotes no words to replace: no press can write it, only Claude. */
export const isPlain = (side: PromptSide): boolean => side.idea !== undefined && side.change.old.trim() === '';
/** Whether a side has exact words to draw; a suggestion in plain words alone has none. */
export const hasWords = (side: PromptSide): boolean => side.idea === undefined || side.change.old !== '' || side.change.new !== '';

/** A file's text as last looked at: null when the file is gone, undefined when it could not be read. */
export type PromptTexts = ReadonlyMap<string, string | null | undefined>;

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Whether quoted words stand in a text, however its lines are broken. */
export const holdsQuote = (text: string, quote: string): boolean => flat(quote) !== '' && flat(text).includes(flat(quote));

/** Whether a text states an order itself and does not only cite it: a file that excepts a sentence quotes it, and is not where it comes from. */
export const statesQuote = (text: string, quote: string): boolean => holdsQuote(text.replace(/"[^"\n]*"|“[^”\n]*”/g, (cited) => (holdsQuote(cited, quote) ? '""' : cited)), quote);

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
const isIdea = (value: unknown): boolean => {
  const idea = value as PromptIdea | null;
  return typeof idea === 'object' && idea !== null && [idea.goal, idea.friction, idea.change, idea.saves].every(isText);
};
const isSide = (value: unknown): boolean => {
  const side = value as PromptSide | null;
  return typeof side === 'object' && side !== null && isText(side.source) && isText(side.order) && [side.path, side.real, side.blocked].every((one) => one === undefined || isText(one)) && isText(side.change?.old) && isText(side.change?.new) && (side.idea === undefined || isIdea(side.idea));
};
const isWritten = (value: unknown): boolean => {
  const written = value as PromptWritten | null;
  return typeof written === 'object' && written !== null && SIDE_NAMES.includes(written.side) && [written.real, written.old, written.new, written.before, written.after].every(isText) && [written.at, written.line, written.when].every(Number.isFinite);
};
const isPending = (value: unknown): boolean => {
  const pending = value as PromptPending | null;
  return typeof pending === 'object' && pending !== null && ['write', 'undo'].includes(pending.what) && isWritten(pending.written) && [pending.at, pending.when].every(Number.isFinite);
};

/** An entry off its file's text; undefined for a text this version does not know. */
export function entryParse(text: string): PromptEntry | undefined {
  let entry: PromptEntry;
  try { entry = JSON.parse(text) as PromptEntry; }
  catch { return undefined; }
  if (typeof entry !== 'object' || entry === null || entry.version !== 1 || !/^[\w-]{1,64}$/.test(entry.id)) return undefined;
  if (typeof entry.sides !== 'object' || entry.sides === null || !['open', 'fixed', 'gone', 'handed'].includes(entry.state)) return undefined;
  const wanted: PromptSideName[] = entry.kind === 'conflict' ? ['followed', 'ignored'] : entry.kind === 'wording' ? ['wording'] : [];
  if (wanted.length === 0 || !wanted.every((name) => isSide(entry.sides[name]))) return undefined;
  if ((entry.written !== undefined && !isWritten(entry.written)) || (entry.pending !== undefined && !isPending(entry.pending))) return undefined;
  return [entry.first, entry.last, entry.times].every(Number.isFinite) && isText(entry.why) ? entry : undefined;
}

/** Newest first, the open ones above the closed; of one moment by id, which ranks a reflection's suggestions. */
export const entriesSorted = (entries: readonly PromptEntry[]): PromptEntry[] =>
  [...entries].sort((a, b) => Number(b.state === 'open') - Number(a.state === 'open') || b.last - a.last || (a.id < b.id ? -1 : 1));

/** The entries that leave the list: closed long ago, or past the cap, oldest closed first. */
export function entriesStale(entries: readonly PromptEntry[], now: number): PromptEntry[] {
  const sorted = entriesSorted(entries);
  return sorted.filter((entry, at) => at >= ENTRIES_CAP || (entry.state !== 'open' && now - entry.last > CLOSED_KEPT_MS));
}
