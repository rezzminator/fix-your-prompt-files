import type { PromptCall, PromptCheck, PromptEntry, PromptSide, PromptSideName } from '../contract';
import { hasWords, isPlain, SIDE_NAMES } from './entries';
import { changeRows } from './marked';
import { isPress, rowWidth, sideDrawn, type Press, type PressPart, type Row, type Span } from './node';
import { isPluginCopy } from './prompt-files';
import { cutRows, cutStart, cutWords, drawable, oneLine, widthOf, wrap } from './text';

// The notice above the prompt, and the parts the list and the transcript's card draw it from: one accent bar down the
// left edge, the order followed, the order ignored, and the two ways to settle it. It takes at most the rows it is given;
// a press writes only under the whole change.

/** Under this many columns a label stands on its own row, the narrowest cut apart. */
export const NARROW = 60;
/** Text wider than this is hard to read back. */
const TEXT_MOST = 100;
const LABEL = 11;
const BAR = '▎ ';

/** A colour is a key of the person's theme, never a value of the plugin's own. */
export type Tone = 'warning' | 'success' | 'suggestion' | 'inactive';
export type PathOf = (path: string) => string;

export type NoticeInput = {
  entry: PromptEntry;
  checks: Record<string, PromptCheck>;
  columns: number;
  rows: number;
  /** Conflicts waiting to be dismissed, this one included, and the entries open on the list. */
  waiting: number;
  open: number;
  said?: string;
  /** The side whose change is shown in place of the orders. */
  turned?: 'followed' | 'ignored';
  pathOf: PathOf;
};
/** What the parts need, wherever they are drawn. */
type Drawing = Pick<NoticeInput, 'entry' | 'checks' | 'pathOf' | 'columns'> & { waiting?: number };

/** The letter of each button. `ctrl+x` and the letter presses it from the prompt, so each is one Claude Code leaves unbound after `ctrl+x` (a, b, d, x and y are taken). */
export const KEYS = { ignored: 'f', followed: 'n', wording: 'f', undo: 'u', list: 'l', leave: 'q' } as const;

/** The keys the band answers to: those of the drawing begun last among the ones that ended. */
export function drawnKeys() {
  let begun = 0, set = 0, keys: ReadonlyMap<string, Press> = new Map();
  return {
    now: () => keys,
    /** Called as a drawing begins; what it returns sets that drawing's keys, unless a later one already has. */
    begin: () => {
      const at = begun += 1;
      return (next: ReadonlyMap<string, Press>): void => { if (at >= set) { set = at; keys = next; } };
    },
  };
}

/** What `ctrl+x` and a letter presses: a button of the notice or the quiet lines, else the list where the chat has its key. A pane presses its own letters. */
export const letterPress = (letter: string, component: string, drawn: ReadonlyMap<string, Press>, hasListKey: boolean): Press | undefined =>
  component === 'Pane' ? undefined : drawn.get(letter) ?? (letter === KEYS.list && hasListKey ? { does: 'list' } : undefined);

/** Whether a chat whose module was reloaded keeps the list key: it filed a conflict while it had a screen. */
export const listKeyKept = (calls: readonly PromptCall[], entries: readonly PromptEntry[]): boolean =>
  calls.some((call) => call.hasScreen && entries.some((entry) => entry.id === call.id && entry.kind === 'conflict'));

/** The letters a notice answers: its drawn buttons' own, and on a change too long for it that side's letter, which opens the list as `l` does. */
export function noticeKeys(rows: readonly Row[], turned?: 'followed' | 'ignored'): Map<string, Press> {
  const keys = new Map(rows.flatMap((row) => row.filter(isPress)).flatMap((part): [string, Press][] => (part.hotkey === undefined ? [] : [[part.hotkey, part.press]])));
  const list = keys.get(KEYS.list);
  if (turned !== undefined && list !== undefined && !keys.has(KEYS[turned])) keys.set(KEYS[turned], list);
  return keys;
}

/** How much is drawn: everything, or less where the room is short. */
type Cut = { isAiry: boolean; isWhy: boolean; orderRows: number; isChange: boolean; isTight?: boolean; isSmall?: boolean };
const WHOLE: Cut = { isAiry: true, isWhy: true, orderRows: Infinity, isChange: true };
/** In the order things leave: blank rows, the reason, the orders' rows, the change's words, then all but the files. */
const CUTS: Cut[] = [
  WHOLE,
  { ...WHOLE, isAiry: false },
  { isAiry: false, isWhy: false, orderRows: Infinity, isChange: true },
  { isAiry: false, isWhy: false, orderRows: 2, isChange: true },
  { isAiry: false, isWhy: false, orderRows: 1, isChange: true },
  { isAiry: false, isWhy: false, orderRows: 1, isChange: false },
  { isAiry: false, isWhy: false, orderRows: 1, isChange: false, isTight: true },
  { isAiry: false, isWhy: false, orderRows: 0, isChange: false, isTight: true, isSmall: true },
];

export const checkKey = (id: string, side: string): string => `${id}/${side}`;

export const roomOf = (columns: number): number => Math.max(10, Math.min(TEXT_MOST, columns - BAR.length));

export const barred = (rows: readonly Row[], tone: Tone): Row[] => rows.map((row) => [{ text: BAR, color: tone }, ...row]);

/** What a side is called in one line: its file, or the name the model gave when no file was found. */
export const sideTitle = (side: PromptSide, pathOf: PathOf): string => (side.path === undefined ? oneLine(side.source) : pathOf(side.path));

/** A file by its last part; a SKILL.md keeps its folder, which names the skill. */
export const shortPath = (path: string): string => path.split('/').slice(path.endsWith('SKILL.md') ? -2 : -1).join('/');

/** Each side's file by its last part, with as many parent folders as tell two apart. */
export function fileNames(entry: PromptEntry, pathOf: PathOf): Partial<Record<PromptSideName, string>> {
  const titles = SIDE_NAMES.flatMap((name) => { const side = entry.sides[name]; return side === undefined ? [] : [[name, sideTitle(side, pathOf)] as const]; });
  const tail = (title: string, parts: number) => title.split('/').slice(-parts).join('/');
  return Object.fromEntries(titles.map(([name, title]) => {
    let parts = title.endsWith('SKILL.md') ? 2 : 1;
    while (parts < title.split('/').length && titles.some(([, other]) => other !== title && tail(other, parts) === tail(title, parts))) parts += 1;
    return [name, tail(title, parts)];
  }));
}

/** A button on its own ground; the surface draws its key before it, `a: `. */
export const button = (label: string, press: Press, hotkey: string | undefined, room: number): PressPart => ({ spans: [{ text: ` ${cutWords(label, room - 5)} `, isBold: true }], press, isGrounded: true, ...(hotkey === undefined ? {} : { hotkey }) });

/** Buttons and words side by side, going on to the next row where they do not fit. */
function packed(parts: readonly Row[number][], width: number): Row[] {
  const rows: Row[number][][] = [[]];
  for (const part of parts) {
    const row = rows.at(-1)!;
    if (row.length === 0) row.push(part);
    else if (rowWidth([...row, { text: '  ' }, part]) <= width) row.push({ text: '  ' }, part);
    else rows.push([part]);
  }
  return rows;
}

/** The undo button's press, carrying the change it is drawn under. */
export const undoPress = (entry: PromptEntry): Press => ({ does: 'undo', id: entry.id, ...(entry.written === undefined ? {} : { drawn: { path: entry.written.real, old: entry.written.old, new: entry.written.new } }) });

const indented = (rows: readonly Row[], columns: number): Row[] => (columns < NARROW ? [...rows] : rows.map((row) => [{ text: ' '.repeat(LABEL) }, ...row]));
const textRoom = (columns: number): number => roomOf(columns) - (columns < NARROW ? 0 : LABEL);
const dimRows = (text: string, width: number): Row[] => wrap(text, width).map((line) => [{ text: line, isDim: true }]);

function fileOf(input: Drawing, name: PromptSideName): string {
  const check = input.checks[checkKey(input.entry.id, name)];
  return `${sideTitle(input.entry.sides[name]!, input.pathOf)}${check?.isReady === true ? `:${check.line}` : ''}`;
}

const LABELS: Record<PromptSideName, Span> = { followed: { text: 'followed', color: 'success', isBold: true }, ignored: { text: 'ignored', color: 'error', isBold: true }, wording: { text: 'wording', color: 'suggestion', isBold: true } };

/** One side: its label, its file and line, its order, and for the followed one why it won. */
export function sideRows(input: Drawing, name: 'followed' | 'ignored', cut: { orderRows: number; isWhy: boolean; isSmall?: boolean }): Row[] {
  const { entry, columns } = input, side = entry.sides[name], isNarrow = columns < NARROW, width = textRoom(columns), label = LABELS[name];
  if (side === undefined) return [];
  const column = { ...label, text: label.text.padEnd(LABEL) }, file = (room: number): Span => ({ text: cutStart(fileOf(input, name), room), isBold: true });
  // Under the narrowest cut the label and the file share a row even in a narrow window.
  const head: Row[] = !isNarrow ? [[column, file(width)]] : cut.isSmall === true ? [[column, file(roomOf(columns) - LABEL)]] : [[label], [file(width)]];
  const order: Row[] = cut.orderRows === 0 ? [] : cutRows(wrap(oneLine(side.order), width), cut.orderRows, width).map((text) => [{ text }]);
  const why = name === 'followed' && cut.isWhy && entry.why !== '' ? dimRows(`because: ${oneLine(entry.why)}`, width) : [];
  return [...head, ...indented([...order, ...why], columns)];
}

/** The label of a button that settles one side: written here, or by Claude where the file cannot be. */
export function fixLabel(entry: PromptEntry, name: PromptSideName, isHanded: boolean, pathOf: PathOf): string {
  const words = isHanded ? 'have Claude fix it' : `fix ${fileNames(entry, pathOf)[name]!}`;
  return name === 'wording' ? `${words[0]!.toUpperCase()}${words.slice(1)}` : `${name === 'ignored' ? 'Yes' : 'No'}, ${words}`;
}

/** A side's exact words, marked; none for a suggestion in plain words alone. */
const wordRows = (side: PromptSide, width: number): Row[] => (hasWords(side) ? changeRows(side.change, width) : []);

/** The button that settles one side, written here or handed to Claude, and its change; without the change's words it only turns to them. */
function fixRows(input: Drawing, name: PromptSideName, isChange: boolean): Row[] {
  const { entry, columns } = input, side = entry.sides[name]!, check = input.checks[checkKey(entry.id, name)], room = roomOf(columns), file = fileNames(entry, input.pathOf)[name]!, hotkey = KEYS[name];
  if (!isChange) return packed([button('See the fix…', { does: 'turn', id: entry.id, side: name }, hotkey, room), { text: cutStart(file, Math.max(8, room - 20)), isDim: true }], room);
  // A side not looked at yet keeps its write button: the press looks for itself.
  const isHanded = side.path === undefined || isPlain(side) || check?.isReady === false, label = fixLabel(entry, name, isHanded, input.pathOf);
  const press: Press = { does: isHanded ? 'hand' : 'write', id: entry.id, side: name, drawn: sideDrawn(side) };
  // A suggestion has no label column to stand under.
  const width = name === 'wording' ? room : textRoom(columns);
  const change = [...wordRows(side, width), ...(check?.isReady === false ? dimRows(`cannot be written here: ${check.why}`, width) : [])];
  return [[{ ...button(label, press, hotkey, room), below: change.length }], ...(name === 'wording' ? change : indented(change, columns))];
}

const stateLine = (entry: PromptEntry): string => (entry.state === 'gone' ? 'gone from the files' : entry.state === 'handed' ? 'handed to Claude' : entry.moved === true ? 'changed since its fix' : 'fixed');

/** The title and, dim after it, who had to choose and how many wait. */
function titleRows(input: Drawing, isOneRow: boolean): Row[] {
  const { entry, waiting = 1 } = input, room = roomOf(input.columns), title: Span = { text: cutWords('Two prompts disagree', room), color: 'warning', isBold: true };
  const who = entry.agent === undefined ? 'Claude' : `The ${oneLine(entry.agent)} agent`;
  const after = `${entry.state === 'open' ? `${who} had to pick one.` : stateLine(entry)}${waiting > 1 ? ` · 1 of ${waiting}` : ''}`;
  if (widthOf(title.text) + 2 + widthOf(after) <= room) return [[title, { text: `  ${after}`, isDim: true }]];
  if (!isOneRow) return [[title], ...dimRows(after, room)];
  const left = room - widthOf(title.text) - 2;
  return [left < 8 ? [title] : [title, { text: `  ${cutWords(after, left)}`, isDim: true }]];
}

/** A conflict without its footer: the notice's body, and an opened entry of the list. */
function conflictRows(input: Drawing, cut: Cut): Row[] {
  const { entry, columns } = input, air: Row[] = cut.isAiry ? [[]] : [], isOpen = entry.state === 'open';
  const fixes: Row[] = isOpen
    ? (cut.isTight === true ? [] : [...air, [{ text: 'Was that right?', isBold: true }], ...fixRows(input, 'ignored', cut.isChange), ...fixRows(input, 'followed', cut.isChange)])
    : !cut.isChange ? [] : (['ignored', 'followed'] as const).flatMap((name): Row[] => (entry.sides[name] === undefined ? [] : [...air, [{ text: cutStart(fileOf(input, name), roomOf(columns)), isDim: true }], ...indented(changeRows(entry.sides[name]!.change, textRoom(columns)), columns)]));
  return [...titleRows(input, cut.isTight === true), ...air, ...sideRows(input, 'followed', cut), ...air, ...sideRows(input, 'ignored', cut), ...fixes];
}

/** A suggested change to one prompt, as the list's opened entry shows it. */
function wordingRows(input: Drawing): Row[] {
  const { entry, columns } = input, side = entry.sides.wording!, room = roomOf(columns), title: Span = { text: 'Suggested change', color: 'suggestion', isBold: true };
  const file = fileOf(input, 'wording'), left = room - widthOf(title.text) - 2;
  const { idea } = side, plain = wrap(oneLine(idea?.change ?? side.order), room).map((text): Row => [{ text }]);
  const said = idea === undefined ? plain : [...plain, ...dimRows(`It would have saved: ${oneLine(idea.saves)}`, room), ...dimRows(`Met in: ${oneLine(idea.goal)}`, room), ...dimRows(`What happened: ${oneLine(idea.friction)}`, room)];
  // The plain words are part of what a press hands over: a list shows them before it acts.
  const fix = (): Row[] => { const [head, ...rest] = fixRows(input, 'wording', true); return [head!.map((part) => (idea !== undefined && isPress(part) ? { ...part, above: said.length } : part)), ...rest]; };
  return [
    [title, { text: `  ${cutStart(file, left)}`, isBold: true }],
    ...said,
    ...(entry.state === 'open' ? fix() : [...dimRows(stateLine(entry), room), ...wordRows(side, textRoom(columns))]),
  ];
}

const isWritten = (entry: PromptEntry): boolean => entry.state === 'fixed' && entry.written !== undefined && entry.moved !== true;

/** What a written change leaves: where it landed and what the file now says, in at most `most` rows of the change. */
function fixedRows(input: Drawing, cut: { isTold: boolean; most: number }): Row[] {
  const { entry, columns } = input, written = entry.written!, side = entry.sides[written.side]!, room = roomOf(columns);
  const title: Span = { text: 'Fixed', color: 'success', isBold: true };
  const change = changeRows(written, room);
  // Short of room: what the file now says, not what it said.
  const now = (): Row[] => [...wrap(drawable(written.new), room).map((text): Row => [{ text, color: 'success', isBold: true }]).slice(0, Math.max(0, cut.most - 1)), [{ text: '… more in the list', isDim: true }]];
  // A change that will not last must say so, whatever else is cut.
  const warning: Row[] = isPluginCopy(written.real) ? wrap('A plugin’s installed copy: its next update writes over this.', room).map((text) => [{ text, color: 'warning', isBold: true }]) : [];
  return [
    [title, { text: `  ${cutStart(`${sideTitle(side, input.pathOf)}:${written.line}`, room - widthOf(title.text) - 2)}`, isBold: true }],
    ...(change.length <= cut.most ? change : cut.most < 1 ? [] : now()),
    ...warning,
    ...(cut.isTold ? dimRows('Claude knows it now, and new chats load it.', room) : []),
  ];
}

/** An entry as the list's opened one shows it: the notice's own parts, with no footer. */
export function entryRows(input: Drawing): Row[] {
  const { entry, columns } = input, room = roomOf(columns);
  if (entry.state === 'fixed' && entry.written !== undefined) {
    const fixed = fixedRows(input, { isTold: false, most: Infinity });
    const moved: Row[] = entry.moved === true ? dimRows('changed since its fix', room) : [[{ ...button('undo this change', undoPress(entry), KEYS.undo, room), above: fixed.length }]];
    return barred([...fixed, ...moved], entry.moved === true ? 'inactive' : 'success');
  }
  if (entry.sides.wording !== undefined) return barred(wordingRows(input), entry.state === 'open' ? 'suggestion' : 'inactive');
  return barred(conflictRows(input, WHOLE), entry.state === 'open' ? 'warning' : 'inactive');
}

const listLabel = (open: number): string => (open > 1 ? `all ${open} open` : 'the list');

/** The footer's buttons, then how to press them where the last row has room to say it. */
function footerRows(parts: readonly PressPart[], width: number): Row[] {
  const rows = packed(parts, width), last = rows.at(-1)!;
  const hint = ['click, or ctrl+x and the letter', 'click'].find((text) => rowWidth(last) + 3 + widthOf(text) <= width);
  return hint === undefined ? rows : [...rows.slice(0, -1), [...last, { text: `   ${hint}`, isDim: true }]];
}

/** The notice for the conflict on screen, its rows never more than `rows` where anything can still leave. */
export function noticeOf(input: NoticeInput): Row[] {
  const room = roomOf(input.columns);
  const said: Row[] = input.said === undefined ? [] : wrap(input.said, room).slice(0, Math.max(1, input.rows - 4)).map((text) => [{ text, isBold: true }]);
  const budget = input.rows - said.length;
  if (isWritten(input.entry)) return fixedNotice(input, said, budget);
  if (input.turned !== undefined) return turnedNotice(input, input.turned, said, budget);
  const { entry } = input, dismiss = (): PressPart => button('dismiss', { does: 'dismiss', id: entry.id }, KEYS.leave, room);
  let rows: Row[] = [];
  for (const cut of CUTS) {
    const see = cut.isTight === true && entry.state === 'open' ? (['ignored', 'followed'] as const).map((side) => button(`fix ${side}…`, { does: 'turn', id: entry.id, side }, KEYS[side], room)) : [];
    // In the shortest rooms the list opens on this entry, which shows all that was cut.
    const list = button(cut.isSmall === true ? 'list' : listLabel(input.open), cut.isTight === true ? { does: 'open', id: entry.id } : { does: 'list' }, KEYS.list, room);
    rows = [...conflictRows(input, cut), ...said, ...(cut.isAiry ? [[] as Row] : []), ...footerRows([dismiss(), ...see, list], room)];
    if (rows.length <= input.rows) break;
  }
  return barred(rows, 'warning');
}

function fixedNotice(input: NoticeInput, said: readonly Row[], budget: number): Row[] {
  const { entry } = input, room = roomOf(input.columns);
  const footer = footerRows([
    button(input.waiting > 1 ? 'next conflict' : 'done', { does: 'dismiss', id: entry.id }, KEYS.leave, room),
    button('undo', undoPress(entry), KEYS.undo, room),
    button(listLabel(input.open), { does: 'list' }, KEYS.list, room),
  ], room);
  const fits = (rows: readonly Row[]) => rows.length + footer.length <= budget;
  let body = fixedRows(input, { isTold: true, most: Infinity });
  if (fits([...body, []])) return barred([...body, ...said, [], ...footer], 'success');
  if (!fits(body)) body = fixedRows(input, { isTold: false, most: Infinity });
  if (!fits(body)) body = fixedRows(input, { isTold: false, most: budget - footer.length - fixedRows(input, { isTold: false, most: 0 }).length });
  return barred([...body, ...said, ...footer], 'success');
}

/** The notice turned to one side's change: the whole of it, and the button that writes it or hands it to Claude. */
function turnedNotice(input: NoticeInput, name: 'followed' | 'ignored', said: readonly Row[], budget: number): Row[] {
  const { entry, columns } = input, room = roomOf(columns), other = name === 'followed' ? 'ignored' : 'followed';
  const [first, ...change] = fixRows(input, name, true), act = first![0] as PressPart, names = fileNames(entry, input.pathOf);
  const label = act.spans[0]!.text.trim();
  const footerAs = (lead: PressPart, isShort: boolean): Row[] => packed([
    lead,
    button(isShort ? 'other file' : `or fix ${names[other] ?? 'the other file'}`, { does: 'turn', id: entry.id, side: other }, KEYS[other], room),
    button('back', { does: 'back', id: entry.id }, KEYS.leave, room),
  ], room);
  const footerFor = (lead: PressPart): Row[] => {
    const full = footerAs(lead, false);
    return full.length === 1 ? full : footerAs(lead, true);
  };
  const footer = footerFor(button(label, act.press, KEYS[name], room));
  const head: Row = [{ ...LABELS[name], text: LABELS[name].text.padEnd(LABEL) }, { text: cutStart(fileOf(input, name), room - LABEL), isBold: true }];
  const whole = [head, ...change];
  // Written only under the whole change: one that does not fit here is left to the list, which scrolls.
  if (whole.length + footer.length <= budget) {
    const spare = budget - whole.length - footer.length, wrapped = titleRows(input, false);
    const title = wrapped.length <= spare ? wrapped : spare > 0 ? titleRows(input, true) : [];
    return barred([...title, ...whole, ...said, ...footer], 'warning');
  }
  const list = footerFor(button('the list', { does: 'open', id: entry.id }, KEYS.list, room));
  return barred([...whole.slice(0, Math.max(1, budget - list.length - 1)), [{ text: cutWords('… longer than this window: open the list', room), isDim: true }], ...said, ...list], 'warning');
}
