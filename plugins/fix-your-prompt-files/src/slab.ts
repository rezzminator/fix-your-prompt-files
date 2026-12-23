import type { PromptCheck, PromptEntry, PromptSide, PromptSideName } from '../contract';
import { COLORS } from './headline';
import type { Press, Row, Span } from './node';
import { cutEnd, cutRows, cutStart, drawable, oneLine, widthOf, wrap } from './text';

// One side of an entry as rows of text on its own ground: which file, what it orders, why it won, and the change that
// would mend it. The poster and the pane's opened entry both draw these.

export type Ground = { fill: string; text: string; dim: string; old: string; new: string };
export const ON_YELLOW: Ground = { fill: COLORS.yellow, text: COLORS.ink, dim: COLORS.dimOnYellow, old: COLORS.oldOnYellow, new: COLORS.newOnYellow };
export const ON_INK: Ground = { fill: COLORS.ink, text: COLORS.cream, dim: COLORS.dimOnInk, old: COLORS.oldOnInk, new: COLORS.newOnInk };

export const groundOf = (side: PromptSideName): Ground => (side === 'ignored' ? ON_INK : ON_YELLOW);

/** How much of a side is drawn: every row, or less where the room is short. */
export type SlabCut = {
  /** Blank rows between the parts. */
  isAiry: boolean;
  /** The most rows an order takes. */
  orderRows: number;
  whyRows: number;
  /** The change's own words are drawn. Only then may a press write it. */
  isWhole: boolean;
  /** No button of its own: the room goes to the order, and the footer leads to the changes. */
  isBare?: boolean;
  /** The caption goes into the button's own words. */
  isTight?: boolean;
};

export const WHOLE: SlabCut = { isAiry: true, orderRows: Infinity, whyRows: Infinity, isWhole: true };

/** One side turned to its change alone, for a poster too short to hold it beside the orders. */
export const TURNED: SlabCut = { isAiry: false, orderRows: 0, whyRows: 0, isWhole: true };

export type SlabInput = {
  entry: PromptEntry;
  name: PromptSideName;
  width: number;
  /** The file as a person writes it. */
  pathOf: (path: string) => string;
  check: PromptCheck | undefined;
  hotkey?: string;
};

const CHIPS: Record<PromptSideName, string> = { followed: ' FOLLOWED ', ignored: ' IGNORED ', wording: ' BETTER WORDS ' };
const CAPTIONS: Record<PromptSideName, string> = { followed: 'Wanted the other one? Change this file:', ignored: 'Right choice? Change this file:', wording: 'Better words:' };

const ABOVE: Record<PromptSideName, string> = { ...CAPTIONS, followed: 'Wanted the other one? Make it say:', ignored: 'Right choice? Make it say:' };

const TIGHT: Record<PromptSideName, string> = { followed: 'wanted the other: write this', ignored: 'right choice: write this', wording: 'write this change' };

/** What a side is called in one line: its file, or the name the model gave when no file was found. */
export const sideTitle = (side: PromptSide, pathOf: (path: string) => string): string => (side.path === undefined ? oneLine(side.source) : pathOf(side.path));

/** A button's face. The surface draws its key before it, `a: `. */
export const face = (label: string, color: string, ground: string): Span[] => [{ text: ` ${label} `, color, ground, isBold: true }];

/** The change as rows: what goes, what comes. */
export function changeRows(change: { old: string; new: string }, width: number, ground: Ground): Row[] {
  const part = (mark: string, text: string, color: string): Row[] => wrap(text, width - 2).map((line, i) => [{ text: `${i === 0 ? mark : ' '} ${line}`, color, isBold: mark === '+' }]);
  return [...part('-', change.old, ground.old), ...(change.new.trim() === '' ? [[{ text: '+ (nothing: the words go)', color: ground.dim }]] : part('+', change.new, ground.new))];
}

export function slabRows(input: SlabInput, cut: SlabCut): Row[] {
  const { entry, name, width, check, hotkey } = input, side = entry.sides[name]!, on = groundOf(name), rows: Row[] = [];
  const air = () => { if (cut.isAiry) rows.push([]); };
  const line = check?.isReady === true ? `:${check.line}` : '', chip = CHIPS[name];
  // Right under the smallest letters a chip's ground would run into them.
  rows.push([{ text: chip, ...(cut.isBare === true ? { color: on.text } : { color: on.fill, ground: on.text }), isBold: true }, { text: ` ${cutStart(`${sideTitle(side, input.pathOf)}${line}`, width - widthOf(chip) - 1)}`, color: on.text }]);
  air();
  const order = name === 'wording' ? oneLine(side.order) : `“${oneLine(side.order)}”`;
  if (cut.orderRows > 0) rows.push(...cutRows(wrap(order, width), cut.orderRows, width).map((text): Row => [{ text, color: on.text, isBold: true }]));
  if (name === 'followed' && entry.why !== '' && cut.whyRows > 0) rows.push(...cutRows(wrap(`why: ${oneLine(entry.why)}`, width), cut.whyRows, width).map((text): Row => [{ text, color: on.dim }]));
  air();
  const press = (label: string, does: Press): Row => [{ spans: face(cutEnd(label, width - 5), on.fill, on.text), press: does, ...(hotkey === undefined ? {} : { hotkey }) }];
  if (cut.isWhole) {
    // Words quoted just above in full are not repeated as the words that go.
    const isAbove = name !== 'wording' && cut.orderRows === Infinity && oneLine(side.change.old) === oneLine(side.order), all = changeRows(side.change, width, on);
    if (cut.isTight !== true) rows.push(...wrap(isAbove ? ABOVE[name] : CAPTIONS[name], width).map((text): Row => [{ text, color: on.dim }]));
    rows.push(...(isAbove ? all.slice(wrap(side.change.old, width - 2).length) : all));
    if (check?.isReady === false) rows.push(...wrap(`cannot write it: ${check.why}`, width).map((text): Row => [{ text, color: on.dim }]));
  }
  if (entry.state !== 'open' || cut.isBare === true) return rows;
  if (!cut.isWhole) rows.push(press('see the change', { does: 'turn', id: entry.id, side: name }));
  else if (check?.isReady === true && side.path !== undefined) rows.push(press(cut.isTight === true ? TIGHT[name] : 'write this change', { does: 'write', id: entry.id, side: name, drawn: { path: side.path, old: side.change.old, new: side.change.new } }));
  else rows.push(press('copy the new words', { does: 'copy', id: entry.id, side: name }));
  return rows;
}

/** The undo button's press, carrying the change it is drawn under. */
export const undoPress = (entry: PromptEntry): Press => ({ does: 'undo', id: entry.id, ...(entry.written === undefined ? {} : { drawn: { path: entry.written.real, old: entry.written.old, new: entry.written.new } }) });

/** What a written change leaves on screen: where it landed, what went, what came. */
export function writtenRows(entry: PromptEntry, width: number, pathOf: (path: string) => string, cut: { isAiry: boolean; changeRows: number }): Row[] {
  const written = entry.written!, on = ON_YELLOW, side = entry.sides[written.side]!;
  const rows: Row[] = [[{ text: ' WRITTEN ', color: on.fill, ground: on.text, isBold: true }, { text: ` ${cutStart(`${sideTitle(side, pathOf)}:${written.line}`, width - 10)}`, color: on.text, isBold: true }]];
  if (cut.isAiry) rows.push([]);
  const change = changeRows({ old: drawable(written.old), new: drawable(written.new) }, width, on);
  if (change.length <= cut.changeRows) return [...rows, ...change];
  // Short of room: what the file now says, not what it said.
  const now = changeRows({ old: '', new: drawable(written.new) }, width, on).slice(1, cut.changeRows);
  return [...rows, ...now, [{ text: '… more in the list', color: on.dim }]];
}
