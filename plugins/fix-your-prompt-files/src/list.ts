import type { PromptCheck, PromptEntry, PromptSideName } from '../contract';
import { hasWords, SIDE_NAMES } from './entries';
import { changeRows } from './marked';
import { isPress, rowWidth, type Row, type Span } from './node';
import { barred, button, entryRows, fileNames, KEYS, NARROW, roomOf, shortPath, sideRows, sideTitle, type PathOf, type Tone } from './notice';
import { ageText, cutEnd, cutRows, cutStart, cutWords, oneLine, widthOf, wrap } from './text';

// The list in one line an entry: the band's quiet line, the pane's rows, an opened entry, the transcript's card, and the
// text a run with no screen prints.

const NAMES: Record<Exclude<PromptSideName, 'wording'>, string> = { followed: 'followed', ignored: 'ignored' };
const SUGGESTED = 'Suggested change';

/** The entry's files, short: `speedup.md × life-cycle.md`. */
export const entryFiles = (entry: PromptEntry, pathOf: PathOf): string => Object.values(fileNames(entry, pathOf)).join(' × ');

export const stateText = (entry: PromptEntry): string => (entry.state === 'open' ? 'not fixed yet' : entry.state === 'gone' ? 'gone from the files' : entry.state === 'handed' ? 'handed to Claude' : entry.moved === true ? 'changed since its fix' : entry.written === undefined ? 'fixed' : `fixed in ${shortPath(entry.written.real)}:${entry.written.line}`);

const toneOf = (entry: PromptEntry): Tone => (entry.state === 'gone' || entry.moved === true ? 'inactive' : entry.state === 'fixed' ? 'success' : entry.kind === 'wording' || entry.state === 'handed' ? 'suggestion' : 'warning');

/** One quiet line above the prompt: a conflict met again, or a suggested change to a prompt. A narrow window takes more. */
export function quietRows(entry: PromptEntry, text: string, columns: number, hasKey: boolean): Row[] {
  const tone: Tone = entry.kind === 'wording' ? 'suggestion' : 'warning';
  const title: Span = { text: entry.kind === 'wording' ? SUGGESTED : 'Prompts disagree again', color: tone, isBold: true };
  const room = columns - 2, clear = button('clear', { does: 'hush', id: entry.id }, hasKey ? KEYS.leave : undefined, room), taken = 2 + 7 + (hasKey ? 3 : 0);
  const open = { does: 'open', id: entry.id } as const, left = room - widthOf(title.text) - 2 - taken;
  // A conflict's two files are never cut away: the line goes on to a second one.
  if (widthOf(text) <= left || (entry.kind === 'wording' && left >= 20)) return barred([[{ press: open, spans: [title, { text: `  ${cutWords(text, left)}` }] }, { text: '  ' }, clear]], tone);
  const lines = entry.kind === 'wording' ? [cutWords(text, room - taken)] : wrap(text, room - taken);
  return barred([[{ press: open, spans: [title] }], ...lines.slice(0, -1).map((line): Row => [{ text: line }]), [{ text: lines.at(-1)! }, { text: '  ' }, clear]], tone);
}

/** What a suggestion asks for, in one line; an earlier version filed only what the words cost. */
const ideaText = (entry: PromptEntry): string => oneLine(entry.sides.wording!.idea?.change ?? entry.sides.wording!.order);

/** What a quiet line says: what is met again and which side won this time; or the first suggestion of `of`. */
export function quietText(entry: PromptEntry, isOther: boolean, pathOf: PathOf, of = 1): string {
  const names = fileNames(entry, pathOf);
  if (entry.kind === 'wording') return `${of > 1 ? `1 of ${of}: ` : ''}${names.wording} · ${ideaText(entry)}`;
  return `${isOther ? 'the other way: ' : ''}${names.followed} won over ${names.ignored}`;
}

export type ListInput = { entries: readonly PromptEntry[]; open: string | null; checks: Record<string, PromptCheck>; said: Record<string, string>; columns: number; now: number; pathOf: PathOf; unread: number; isFocused: boolean; hasNotice: boolean };
/** A row of the pane; `id` on the one that names an entry. */
export type ListPart = { row: Row; id?: string };

/** How a button of the pane is pressed. Its letters are drawn, and answer, only while the pane has the keys: `ctrl+x tab` goes to a notice first. */
function paneHint(input: ListInput): string {
  if (input.isFocused) return 'tab and enter open an entry, its letters press, esc closes';
  const keys = input.hasNotice ? `ctrl+x ${KEYS.list} with an empty prompt` : 'ctrl+x tab';
  // Only an opened entry has buttons with letters.
  return input.entries.some((entry) => entry.id === input.open) ? `click, or ${keys}, then the letter` : `click an entry, or ${keys}, then tab and enter`;
}

const EMPTY = 'No conflict and no suggested change yet. Both show up here by themselves as Claude works.';

const unreadText = (unread: number): string => `${unread} list ${unread === 1 ? 'entry' : 'entries'} could not be read; the plugin log names ${unread === 1 ? 'it' : 'them'}.`;

export function listParts(input: ListInput): ListPart[] {
  const { entries, columns, pathOf } = input, open = entries.filter((entry) => entry.state === 'open').length;
  const warning: ListPart[] = input.unread === 0 ? [] : wrap(unreadText(input.unread), columns).map((text) => ({ row: [{ text, isBold: true }] }));
  if (entries.length === 0) return warning.length > 0 ? warning : wrap(EMPTY, columns).map((text) => ({ row: [{ text, isDim: true }] }));
  const parts: ListPart[] = [...warning, { row: [{ text: cutWords(`${open} open, ${entries.length - open} closed · every chat on this machine adds here`, columns), isDim: true }] }, ...wrap(paneHint(input), columns).map((text): ListPart => ({ row: [{ text, isDim: true }] })), { row: [] }];
  for (const entry of entries) {
    const isOpen = entry.id === input.open, isClosed = entry.state !== 'open', tail = ` ${entry.times > 1 ? `×${entry.times} ` : ''}${ageText(entry.last, input.now)}`;
    const label = `${entryFiles(entry, pathOf)}${isClosed ? ` · ${stateText(entry)}` : ''}`, room = columns - widthOf(tail) - 4, shown = cutWords(label, room);
    parts.push({ id: entry.id, row: [{ press: { does: 'fold', id: entry.id }, spans: [{ text: isOpen ? '▾ ' : '▸ ' }, { text: '▎ ', color: toneOf(entry) }, { text: `${shown}${' '.repeat(Math.max(0, room - widthOf(shown)))}`, isBold: isOpen, isDim: isClosed }, { text: tail, isDim: true }] }] });
    if (isOpen) parts.push(...openedParts(entry, input));
  }
  return parts;
}

const HELD = 'shows it all first';

/**
 * The list's rows as one window on them lets their buttons act: a button that writes or hands over does so only once every row of its
 * change has been in a window, kept in `seen` for each change and width; until then its press scrolls on. The undo of a change
 * in `wrote`, by its press, needs no showing: the change was shown before it was written.
 *
 * The engine tells where the window stood over the rows drawn before: one past the end of these stands at their end, and while
 * the engine may still move it (`isMoving`) nothing counts as shown.
 */
export function seenParts(parts: readonly ListPart[], seen: Map<string, Set<number>>, window: { offset: number; bodyRows: number; isMoving?: boolean }, columns: number, wrote: ReadonlySet<string> = new Set()): ListPart[] {
  const last = Math.max(0, parts.length - window.bodyRows), top = Math.min(window.offset, last);
  return parts.map((part, y) => ({ ...part, row: part.row.flatMap((each): Row[number][] => {
    if (!isPress(each) || (each.above === undefined && each.below === undefined) || wrote.has(JSON.stringify(each.press))) return [each];
    const first = y - (each.above ?? 0), rows = Array.from({ length: (each.above ?? 0) + 1 + (each.below ?? 0) }, (_, at) => at);
    const key = JSON.stringify([each.press, columns]), shown = seen.get(key) ?? new Set<number>();
    seen.set(key, shown);
    if (window.isMoving !== true) for (const at of rows) if (first + at >= top && first + at < top + window.bodyRows) shown.add(at);
    const next = rows.find((at) => !shown.has(at));
    if (next === undefined) return [each];
    const held = { ...each, unseen: Math.min(first + next, last) };
    return window.isMoving !== true && rowWidth([...part.row, { text: `  ${HELD}` }]) <= columns ? [held, { text: `  ${HELD}`, isDim: true }] : [held];
  }) }));
}

function openedParts(entry: PromptEntry, input: ListInput): ListPart[] {
  const { columns, pathOf } = input, said = input.said[entry.id];
  // An open conflict's title already names the agent.
  const met = entry.agent === undefined || (entry.state === 'open' && entry.kind === 'conflict') ? [] : [[{ text: cutWords(`met by the ${oneLine(entry.agent)} agent`, roomOf(columns)), isDim: true }]];
  return [
    ...entryRows({ entry, checks: input.checks, columns, pathOf }),
    ...barred(met, toneOf(entry)),
    ...(said === undefined ? [] : barred(wrap(said, roomOf(columns)).map((text): Row => [{ text, isBold: true }]), toneOf(entry))),
    [] as Row,
  ].map((row) => ({ row }));
}

/** The call's card in the transcript, with its true state now. A conflict is one line where there was a screen for its notice,
 * which holds the orders; else the card holds each side's order in two rows. A suggestion an earlier version filed keeps its whole card. */
export function cardRows(entry: PromptEntry, columns: number, pathOf: PathOf, hasScreen: boolean): Row[] {
  const room = roomOf(columns), tone = toneOf(entry), title: Span = { text: entry.kind === 'wording' ? SUGGESTED : 'Two prompts disagree', color: tone, isBold: true };
  const left = room - widthOf(title.text) - 2, state = stateText(entry);
  const open = { does: 'open', id: entry.id } as const, wording = entry.sides.wording;
  if (wording === undefined && hasScreen) {
    // A narrow row gives up the files' names before it gives up the state.
    const names = fileNames(entry, pathOf), end = ` · ${state}`, named = left - widthOf(end);
    const record = named < 2 ? cutWords(state, left) : `${cutEnd(`${names.followed} over ${names.ignored}`, named)}${end}`;
    const spans = left < 2 ? [{ ...title, text: cutWords(title.text, room) }] : [title, { text: `  ${record}`, isDim: true }];
    return barred([[{ press: open, spans }]], tone);
  }
  const rows: Row[] = [[{ press: open, spans: [title, { text: `  ${cutWords(state, left)}`, isDim: true }] }]];
  if (wording === undefined) for (const name of ['followed', 'ignored'] as const) rows.push(...sideRows({ entry, checks: {}, columns, pathOf }, name, { orderRows: 2, isWhy: false, isSmall: columns < NARROW }));
  else rows.push([{ text: cutStart(sideTitle(wording, pathOf), room), isBold: true }], ...cutRows(wrap(oneLine(wording.order), room), 2, room).map((text): Row => [{ text }]), ...changeRows(wording.change, room));
  return barred(rows, tone);
}

/** A reflection's card: one line a suggestion, which opens it. The whole of each stands in the list. */
export function ideaRows(entries: readonly PromptEntry[], columns: number, pathOf: PathOf): Row[] {
  const room = roomOf(columns);
  return barred([[{ text: cutWords(`${SUGGESTED}${entries.length === 1 ? '' : 's'}`, room), color: 'suggestion', isBold: true }], ...entries.map((entry): Row => {
    const isOpen = entry.state === 'open';
    return [{ press: { does: 'open', id: entry.id }, spans: [{ text: cutWords(`${quietText(entry, false, pathOf)}${isOpen ? '' : ` · ${stateText(entry)}`}`, room), ...(isOpen ? {} : { isDim: true }) }] }];
  })], 'suggestion');
}

/** The list as text, for a run with no screen. */
export function listText(entries: readonly PromptEntry[], pathOf: PathOf, now: number, unread: number): string {
  const open = entries.filter((entry) => entry.state === 'open'), warning = unread === 0 ? [] : [unreadText(unread)];
  if (open.length === 0) return [...warning, ...(entries.length > 0 ? [`Nothing open; ${entries.length} closed.`] : unread === 0 ? [EMPTY] : [])].join('\n\n');
  return [...warning, ...open.map((entry) => {
    const head = `${entry.kind === 'conflict' ? 'Two prompts disagree' : SUGGESTED} · met ${entry.times} time${entry.times === 1 ? '' : 's'}, last ${ageText(entry.last, now)} ago`.replace('last now ago', 'just now');
    const sides = SIDE_NAMES.flatMap((name) => {
      const side = entry.sides[name];
      if (side === undefined) return [];
      const words = hasWords(side) ? [`    - ${oneLine(side.change.old)}`, `    + ${oneLine(side.change.new)}`] : [];
      if (name === 'wording') return [`  ${sideTitle(side, pathOf)}: ${ideaText(entry)}`, ...(side.idea === undefined ? [] : [`    It would have saved: ${oneLine(side.idea.saves)}`]), ...words];
      return [`  ${NAMES[name]}: ${sideTitle(side, pathOf)}: “${oneLine(side.order)}”`, ...words];
    });
    return [head, ...sides].join('\n');
  })].join('\n\n');
}
