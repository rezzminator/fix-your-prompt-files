import type { PromptCheck, PromptEntry, PromptSideName } from '../contract';
import { SIDE_NAMES } from './entries';
import { changeRows } from './marked';
import type { Row, Span } from './node';
import { barred, button, entryRows, fileNames, NARROW, roomOf, shortPath, sideRows, sideTitle, type PathOf, type Tone } from './notice';
import { ageText, cutRows, cutStart, cutWords, oneLine, widthOf, wrap } from './text';

// The list in one line an entry: the band's quiet line, the pane's rows, an opened entry, the transcript's card, and the
// text a run with no screen prints.

const NAMES: Record<PromptSideName, string> = { followed: 'followed', ignored: 'ignored', wording: 'better words' };

/** The entry's files, short: `speedup.md × life-cycle.md`. */
export const entryFiles = (entry: PromptEntry, pathOf: PathOf): string => Object.values(fileNames(entry, pathOf)).join(' × ');

export const stateText = (entry: PromptEntry): string => (entry.state === 'open' ? 'not fixed yet' : entry.state === 'gone' ? 'gone from the files' : entry.moved === true ? 'changed since its fix' : entry.written === undefined ? 'fixed' : `fixed in ${shortPath(entry.written.real)}:${entry.written.line}`);

const toneOf = (entry: PromptEntry): Tone => (entry.state === 'gone' || entry.moved === true ? 'inactive' : entry.state === 'fixed' ? 'success' : entry.kind === 'wording' ? 'suggestion' : 'warning');

/** One quiet line above the prompt: a conflict met again, or better words for one prompt. A narrow window takes more. */
export function quietRows(entry: PromptEntry, text: string, columns: number, hasKey: boolean): Row[] {
  const tone: Tone = entry.kind === 'wording' ? 'suggestion' : 'warning';
  const title: Span = { text: entry.kind === 'wording' ? 'Better words' : 'Prompts disagree again', color: tone, isBold: true };
  const room = columns - 2, clear = button('clear', { does: 'hush', id: entry.id }, hasKey ? 'x' : undefined, room), taken = 2 + 7 + (hasKey ? 3 : 0);
  const open = { does: 'open', id: entry.id } as const, left = room - widthOf(title.text) - 2 - taken;
  // A conflict's two files are never cut away: the line goes on to a second one.
  if (widthOf(text) <= left || (entry.kind === 'wording' && left >= 20)) return barred([[{ press: open, spans: [title, { text: `  ${cutWords(text, left)}` }] }, { text: '  ' }, clear]], tone);
  const lines = entry.kind === 'wording' ? [cutWords(text, room - taken)] : wrap(text, room - taken);
  return barred([[{ press: open, spans: [title] }], ...lines.slice(0, -1).map((line): Row => [{ text: line }]), [{ text: lines.at(-1)! }, { text: '  ' }, clear]], tone);
}

/** What a quiet line says: what is met again and which side won this time. */
export function quietText(entry: PromptEntry, isOther: boolean, pathOf: PathOf): string {
  const names = fileNames(entry, pathOf);
  if (entry.kind === 'wording') return `${names.wording} · ${oneLine(entry.sides.wording!.order)}`;
  return `${isOther ? 'the other way: ' : ''}${names.followed} won over ${names.ignored}`;
}

export type ListInput = { entries: readonly PromptEntry[]; open: string | null; checks: Record<string, PromptCheck>; said: Record<string, string>; columns: number; now: number; pathOf: PathOf; unread: number };
/** A row of the pane; `id` on the one that names an entry. */
export type ListPart = { row: Row; id?: string };

const EMPTY = 'No conflict and no bad wording met yet. Both show up here by themselves as Claude works.';

const unreadText = (unread: number): string => `${unread} list ${unread === 1 ? 'entry' : 'entries'} could not be read; the plugin log names ${unread === 1 ? 'it' : 'them'}.`;

export function listParts(input: ListInput): ListPart[] {
  const { entries, columns, pathOf } = input, open = entries.filter((entry) => entry.state === 'open').length;
  const warning: ListPart[] = input.unread === 0 ? [] : wrap(unreadText(input.unread), columns).map((text) => ({ row: [{ text, isBold: true }] }));
  if (entries.length === 0) return warning.length > 0 ? warning : wrap(EMPTY, columns).map((text) => ({ row: [{ text, isDim: true }] }));
  const parts: ListPart[] = [...warning, { row: [{ text: cutWords(`${open} open, ${entries.length - open} closed · every chat on this machine adds here`, columns), isDim: true }] }, { row: [] }];
  for (const entry of entries) {
    const isOpen = entry.id === input.open, isClosed = entry.state !== 'open', tail = ` ${entry.times > 1 ? `×${entry.times} ` : ''}${ageText(entry.last, input.now)}`;
    const label = `${entryFiles(entry, pathOf)}${isClosed ? ` · ${stateText(entry)}` : ''}`, room = columns - widthOf(tail) - 4, shown = cutWords(label, room);
    parts.push({ id: entry.id, row: [{ press: { does: 'fold', id: entry.id }, spans: [{ text: isOpen ? '▾ ' : '▸ ' }, { text: '▎ ', color: toneOf(entry) }, { text: `${shown}${' '.repeat(Math.max(0, room - widthOf(shown)))}`, isBold: isOpen, isDim: isClosed }, { text: tail, isDim: true }] }] });
    if (isOpen) parts.push(...openedParts(entry, input));
  }
  return parts;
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

/** The call's card in the transcript: its true state now, and each side's order in two rows. */
export function cardRows(entry: PromptEntry, columns: number, pathOf: PathOf): Row[] {
  const room = roomOf(columns), tone = toneOf(entry), title: Span = { text: entry.kind === 'wording' ? 'Better words' : 'Two prompts disagree', color: tone, isBold: true };
  const left = room - widthOf(title.text) - 2, state = stateText(entry);
  const rows: Row[] = [[{ press: { does: 'open', id: entry.id }, spans: [title, { text: `  ${cutWords(state, left)}`, isDim: true }] }]];
  const wording = entry.sides.wording;
  if (wording === undefined) for (const name of ['followed', 'ignored'] as const) rows.push(...sideRows({ entry, checks: {}, columns, pathOf }, name, { orderRows: 2, isWhy: false, isSmall: columns < NARROW }));
  else rows.push([{ text: cutStart(sideTitle(wording, pathOf), room), isBold: true }], ...cutRows(wrap(oneLine(wording.order), room), 2, room).map((text): Row => [{ text }]), ...changeRows(wording.change, room));
  return barred(rows, tone);
}

/** The list as text, for a run with no screen. */
export function listText(entries: readonly PromptEntry[], pathOf: PathOf, now: number, unread: number): string {
  const open = entries.filter((entry) => entry.state === 'open'), warning = unread === 0 ? [] : [unreadText(unread)];
  if (open.length === 0) return [...warning, ...(entries.length > 0 ? [`Nothing open; ${entries.length} closed.`] : unread === 0 ? [EMPTY] : [])].join('\n\n');
  return [...warning, ...open.map((entry) => {
    const head = `${entry.kind === 'conflict' ? 'Two prompts disagree' : 'Better words'} · met ${entry.times} time${entry.times === 1 ? '' : 's'}, last ${ageText(entry.last, now)} ago`.replace('last now ago', 'just now');
    const sides = SIDE_NAMES.flatMap((name) => {
      const side = entry.sides[name];
      if (side === undefined) return [];
      return [`  ${NAMES[name]}: ${sideTitle(side, pathOf)}: ${name === 'wording' ? oneLine(side.order) : `“${oneLine(side.order)}”`}`, `    - ${oneLine(side.change.old)}`, `    + ${oneLine(side.change.new)}`];
    });
    return [head, ...sides].join('\n');
  })].join('\n\n');
}
