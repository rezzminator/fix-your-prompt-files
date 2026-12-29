import type { PromptSide, PromptSideName } from '../contract';
import { widthOf } from './text';

// A drawing as plain data: src/ words and measures it, the hooks module turns it into the surface's own elements.

/** What a press does; the hooks module runs it. */
export type Press =
  | { does: 'write'; id: string; side: PromptSideName; drawn?: Drawn }
  | { does: 'turn'; id: string; side: PromptSideName }
  | { does: 'hand'; id: string; side: PromptSideName; drawn?: Drawn }
  | { does: 'undo'; id: string; drawn?: Drawn }
  | { does: 'dismiss' | 'open' | 'fold' | 'hush' | 'back'; id: string }
  | { does: 'list' };

/** What a press had on screen: the file and the words. Nothing else may be written or handed over by it. */
export type Drawn = { path: string; old: string; new: string; /** A suggestion's change in plain words. */ said?: string };
export const sideDrawn = (side: PromptSide): Drawn => ({ path: side.path ?? '', old: side.change.old, new: side.change.new, ...(side.idea === undefined ? {} : { said: side.idea.change }) });

export type Span = { text: string; color?: string; isBold?: boolean; isDim?: boolean; isStruck?: boolean };
export type PressPart = {
  spans: Span[]; press: Press; hotkey?: string; isGrounded?: boolean;
  /** The rows above and below the button that hold the change it writes or hands over: a scrolling list shows them all before it does. */
  above?: number; below?: number;
  /** The row of the drawing that brings the first of them not yet shown into the window: a press scrolls there and writes nothing. */
  unseen?: number;
};
/** One row of a drawing: runs of text and buttons, left to right. */
export type Row = readonly (Span | PressPart)[];

export const isPress = (part: Span | PressPart): part is PressPart => 'press' in part;
/** Cells a row takes; a button with a key is drawn behind `a: `. */
export const rowWidth = (row: Row): number => row.reduce((sum, part) => sum + (isPress(part) ? part.spans.reduce((n, span) => n + widthOf(span.text), part.hotkey === undefined ? 0 : 3) : widthOf(part.text)), 0);
/** A press's address within one drawing. */
export const pressKey = (press: Press): string => Object.entries(press).filter(([key]) => key !== 'drawn').map(([, value]) => value).join('/');
