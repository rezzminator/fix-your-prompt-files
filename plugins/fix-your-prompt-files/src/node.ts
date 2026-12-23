import type { PromptSideName } from '../contract';
import { widthOf } from './text';

// A drawing as plain data: src/ words and measures it, the hooks module turns it into the surface's own elements.

/** What a press does; the hooks module runs it. */
export type Press =
  | { does: 'write'; id: string; side: PromptSideName }
  | { does: 'turn'; id: string; side: PromptSideName }
  | { does: 'copy'; id: string; side: PromptSideName }
  | { does: 'undo' | 'dismiss' | 'open' | 'fold' | 'hush' | 'back'; id: string }
  | { does: 'list' };

export type Span = { text: string; color?: string; ground?: string; isBold?: boolean; isDim?: boolean };
export type PressPart = { spans: Span[]; press: Press; hotkey?: string };
/** One row of a drawing: runs of text and buttons, left to right. */
export type Row = readonly (Span | PressPart)[];

export const isPress = (part: Span | PressPart): part is PressPart => 'press' in part;
/** Cells a row takes; a button with a key is drawn behind `a: `. */
export const rowWidth = (row: Row): number => row.reduce((sum, part) => sum + (isPress(part) ? part.spans.reduce((n, span) => n + widthOf(span.text), part.hotkey === undefined ? 0 : 3) : widthOf(part.text)), 0);
/** A press's address within one drawing. */
export const pressKey = (press: Press): string => Object.values(press).join('/');
