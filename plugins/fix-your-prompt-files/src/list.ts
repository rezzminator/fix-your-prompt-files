import type { PromptCheck, PromptEntry, PromptSideName } from '../contract';
import { SIDE_NAMES } from './entries';
import { COLORS } from './headline';
import type { Row, Span } from './node';
import { checkKey, SIDE_BY_SIDE } from './poster';
import { changeRows, face, groundOf, ON_YELLOW, sideTitle, slabRows, undoPress, WHOLE, writtenRows, type Ground } from './slab';
import { ageText, cutEnd, cutRows, cutStart, oneLine, widthOf, wrap } from './text';

// The list in one line an entry: the band's quiet line, the pane's rows, an opened entry, the transcript's card, and the
// text a run with no screen prints.

type PathOf = (path: string) => string;

const NAMES: Record<PromptSideName, string> = { followed: 'followed', ignored: 'ignored', wording: 'better words' };
const lastPart = (text: string): string => text.split('/').slice(text.endsWith('SKILL.md') ? -2 : -1).join('/');
const shortTitle = (entry: PromptEntry, name: PromptSideName, pathOf: PathOf): string => lastPart(sideTitle(entry.sides[name]!, pathOf));

/** The entry's files, short: `speedup.md × life-cycle.md`. */
export const entryFiles = (entry: PromptEntry, pathOf: PathOf): string => SIDE_NAMES.filter((name) => entry.sides[name] !== undefined).map((name) => shortTitle(entry, name, pathOf)).join(' × ');

export const stateText = (entry: PromptEntry): string => (entry.state === 'open' ? 'not fixed yet' : entry.state === 'gone' ? 'gone from the files' : entry.moved === true ? 'changed since its fix' : entry.written === undefined ? 'fixed' : `fixed in ${lastPart(entry.written.real)}:${entry.written.line}`);

/** The two halves of the brand, small: ink on yellow, the crack, yellow on ink. */
export const brandSpans = (kind: PromptEntry['kind']): Span[] => (kind === 'wording'
  ? [{ text: ' BETTER WORDS ', color: COLORS.ink, ground: COLORS.yellow, isBold: true }]
  : [{ text: ' PROMPT ', color: COLORS.ink, ground: COLORS.yellow, isBold: true }, { text: '▚', color: COLORS.red, ground: COLORS.ink }, { text: ' CONFLICT ', color: COLORS.yellow, ground: COLORS.ink, isBold: true }]);

/** One quiet line above the prompt: a conflict met again, or better words for one prompt. */
export function quietRow(entry: PromptEntry, text: string, columns: number, hasKey: boolean): Row {
  const brand = brandSpans(entry.kind), room = columns - brand.reduce((sum, span) => sum + widthOf(span.text), 0) - 12;
  return [{ spans: [...brand, { text: ` ${cutEnd(text, room)}` }], press: { does: 'open', id: entry.id } }, { text: ' ' }, { spans: [{ text: ' clear ', color: COLORS.cream, ground: COLORS.quiet }], press: { does: 'hush', id: entry.id }, ...(hasKey ? { hotkey: 'x' } : {}) }];
}

/** What a quiet line says: what is met again and which side won this time. */
export function quietText(entry: PromptEntry, isOther: boolean, pathOf: PathOf): string {
  if (entry.kind === 'wording') return `${shortTitle(entry, 'wording', pathOf)} · ${oneLine(entry.sides.wording!.order)}`;
  return `${isOther ? 'the other way' : 'again'}: ${shortTitle(entry, 'followed', pathOf)} won over ${shortTitle(entry, 'ignored', pathOf)}`;
}

export type ListInput = { entries: readonly PromptEntry[]; open: string | null; checks: Record<string, PromptCheck>; said: Record<string, string>; columns: number; now: number; pathOf: PathOf; unread: number };
/** A part of the pane: a plain row, or an opened entry's slabs. */
export type ListPart = { row: Row; id?: string } | { slabs: { rows: Row[]; ground: Ground; width: number }[]; isStacked: boolean; height: number };

const EMPTY = 'No conflict and no bad wording met yet. Both show up here by themselves as Claude works.';

const unreadText = (unread: number): string => `${unread} list ${unread === 1 ? 'entry' : 'entries'} could not be read; the plugin log names ${unread === 1 ? 'it' : 'them'}.`;

export function listParts(input: ListInput): ListPart[] {
  const { entries, columns, pathOf } = input, open = entries.filter((entry) => entry.state === 'open').length;
  const warning: ListPart[] = input.unread === 0 ? [] : wrap(unreadText(input.unread), columns).map((text) => ({ row: [{ text, isBold: true }] }));
  if (entries.length === 0) return warning.length > 0 ? warning : [{ row: [{ text: cutEnd(EMPTY, columns * 2), isDim: true }] }];
  const parts: ListPart[] = [...warning, { row: [{ text: cutEnd(`${open} open, ${entries.length - open} closed · every chat on this machine adds here`, columns), isDim: true }] }, { row: [] }];
  for (const entry of entries) {
    const isOpen = entry.id === input.open, isClosed = entry.state !== 'open', tail = ` ${entry.times > 1 ? `×${entry.times} ` : ''}${ageText(entry.last, input.now)}`;
    const mark: Span[] = entry.kind === 'conflict' ? [{ text: '▌', color: COLORS.yellow, ground: isClosed ? COLORS.yellow : COLORS.red }, { text: '▐', color: COLORS.ink, ground: isClosed ? COLORS.yellow : COLORS.red }] : [{ text: '▌▐', color: COLORS.yellow, ground: COLORS.ink }];
    const label = `${entryFiles(entry, pathOf)}${isClosed ? ` · ${stateText(entry)}` : ''}`, room = columns - widthOf(tail) - 5, shown = cutEnd(label, room);
    parts.push({ id: entry.id, row: [{ press: { does: 'fold', id: entry.id }, spans: [{ text: isOpen ? '▾ ' : '▸ ' }, ...mark, { text: ` ${shown}${' '.repeat(Math.max(0, room - widthOf(shown)))}`, isBold: isOpen, isDim: isClosed }, { text: tail, isDim: true }] }] });
    if (isOpen) parts.push(...openedParts(entry, input));
  }
  return parts;
}

function openedParts(entry: PromptEntry, input: ListInput): ListPart[] {
  const { columns, pathOf } = input, names = SIDE_NAMES.filter((name) => entry.sides[name] !== undefined), isStacked = columns < SIDE_BY_SIDE * 1.3 || names.length === 1;
  const slabs = names.map((name, i) => {
    const width = isStacked ? columns : i === 0 ? Math.floor(columns / 2) : Math.ceil(columns / 2);
    return { width, ground: groundOf(name), rows: slabRows({ entry, name, width: width - 4, pathOf, check: input.checks[checkKey(entry.id, name)], ...(names.length === 1 ? { hotkey: 'a' } : { hotkey: name === 'followed' ? 'b' : 'a' }) }, WHOLE) };
  });
  const parts: ListPart[] = [];
  if (entry.state === 'fixed' && entry.written !== undefined) {
    const rows = writtenRows(entry, columns - 4, pathOf, { isAiry: true, changeRows: Infinity });
    parts.push({ slabs: [{ width: columns, ground: ON_YELLOW, rows: [...rows, ...(entry.moved === true ? [] : [[{ spans: face('undo this change', COLORS.yellow, COLORS.ink), press: undoPress(entry), hotkey: 'u' }]])] }], isStacked: true, height: 0 });
  } else parts.push({ slabs, isStacked, height: Math.max(...slabs.map((slab) => slab.rows.length)) });
  const said = input.said[entry.id];
  if (said !== undefined) parts.push(...wrap(said, columns).map((text): ListPart => ({ row: [{ text, isBold: true }] })));
  if (entry.agent !== undefined) parts.push({ row: [{ text: cutEnd(`met by the ${oneLine(entry.agent)} agent`, columns), isDim: true }] });
  parts.push({ row: [] });
  return parts;
}

/** The call's card in the transcript: the brand, its true state now, and each side in two rows. */
export function cardRows(entry: PromptEntry, columns: number, pathOf: PathOf): Row[] {
  const width = Math.min(columns, 120), brand = brandSpans(entry.kind), used = brand.reduce((sum, span) => sum + widthOf(span.text), 0);
  const state = stateText(entry), head: Row = [{ press: { does: 'open', id: entry.id }, spans: [...brand, { text: ` ${cutEnd(state, width - used - 1)}`, isBold: true, ...(entry.state === 'open' ? {} : { isDim: true }) }] }];
  const rows: Row[] = [head];
  for (const name of SIDE_NAMES) {
    const side = entry.sides[name];
    if (side === undefined) continue;
    const on = groundOf(name), chip = ` ${NAMES[name].padEnd(name === 'wording' ? 12 : 8)} `, room = width - chip.length - 1;
    const order = name === 'wording' ? oneLine(side.order) : `“${oneLine(side.order)}”`, lines = cutRows(wrap(order, room), 2, room);
    rows.push([{ text: chip, color: on.text, ground: on.fill, isBold: true }, { text: ` ${cutStart(sideTitle(side, pathOf), room)}` }], [{ text: ' '.repeat(chip.length), ground: on.fill }, { text: ` ${lines[0]!}`, isBold: name !== 'wording' }], ...lines.slice(1).map((line): Row => [{ text: ' '.repeat(chip.length), ground: on.fill }, { text: ` ${line}`, isBold: name !== 'wording' }]));
    if (name === 'wording') rows.push(...changeRows(side.change, room, { ...on, old: '', new: '', dim: '' }).map((row): Row => [{ text: ' '.repeat(chip.length), ground: on.fill }, { text: ' ' }, ...row.map((part) => ({ text: (part as Span).text, isDim: (part as Span).isBold !== true, isBold: (part as Span).isBold === true }))]));
  }
  return rows;
}

/** The list as text, for a run with no screen. */
export function listText(entries: readonly PromptEntry[], pathOf: PathOf, now: number, unread: number): string {
  const open = entries.filter((entry) => entry.state === 'open'), warning = unread === 0 ? [] : [unreadText(unread)];
  if (open.length === 0) return [...warning, ...(entries.length > 0 ? [`Nothing open; ${entries.length} closed.`] : unread === 0 ? [EMPTY] : [])].join('\n\n');
  return [...warning, ...open.map((entry) => {
    const head = `${entry.kind === 'conflict' ? 'PROMPT CONFLICT' : 'BETTER WORDS'} · met ${entry.times} time${entry.times === 1 ? '' : 's'}, last ${ageText(entry.last, now)} ago`.replace('last now ago', 'just now');
    const sides = SIDE_NAMES.flatMap((name) => {
      const side = entry.sides[name];
      if (side === undefined) return [];
      return [`  ${NAMES[name]}: ${sideTitle(side, pathOf)}: ${name === 'wording' ? oneLine(side.order) : `“${oneLine(side.order)}”`}`, `    - ${oneLine(side.change.old)}`, `    + ${oneLine(side.change.new)}`];
    });
    return [head, ...sides].join('\n');
  })].join('\n\n');
}
