import type { PromptWritten, PromptSideName } from '../contract';
import { unseenOf } from './text';

// A suggested change against a file's text: where it would land, the text after it, and the way back.

/** The text kept on each side of a written change, to find it again. */
const AROUND = 60;
/** The files a press may write: prompt files are text a person reads. */
const WRITABLE = /\.(md|mdc|markdown|txt)$/i;

export type PromptPlace = { at: number; line: number; old: string; new: string };
export type PromptNo = { why: string };

export const isPromptFile = (path: string): boolean => WRITABLE.test(path);

const lineAt = (text: string, at: number): number => text.slice(0, at).split('\n').length;

/** Where `part` stands in `text`, when it stands there exactly once; else how often it does, 2 for more than once. */
function onlyPlace(text: string, part: string): { at: number } | { count: 0 | 2 } {
  const at = text.indexOf(part);
  if (at < 0) return { count: 0 };
  return text.indexOf(part, at + 1) < 0 ? { at } : { count: 2 };
}

/** Where the change would land: only where its old words stand exactly once. A file with CRLF ends takes the change with them. */
export function changePlace(text: string, change: { old: string; new: string }): PromptPlace | PromptNo {
  if (change.old.trim() === '') return { why: 'the suggestion quotes no words to replace' };
  if (change.old === change.new) return { why: 'the suggestion changes nothing' };
  const known = new Set(unseenOf(change.old));
  if (unseenOf(change.new).some((ch) => !known.has(ch))) return { why: 'the new words hold hidden characters' };
  const forms = [change, ...(text.includes('\r\n') ? [{ old: change.old.replace(/\r?\n/g, '\r\n'), new: change.new.replace(/\r?\n/g, '\r\n') }] : [])];
  for (const form of forms) {
    const place = onlyPlace(text, form.old);
    if ('at' in place) return { at: place.at, line: lineAt(text, place.at), old: form.old, new: forms.at(-1)!.new };
    if (place.count === 2) return { why: 'the old words stand more than once in the file' };
  }
  return { why: 'the old words are not in the file, word for word' };
}

export const changeApplied = (text: string, place: PromptPlace): string => text.slice(0, place.at) + place.new + text.slice(place.at + place.old.length);

export const changeWritten = (text: string, place: PromptPlace, by: { side: PromptSideName; real: string; when: number }): PromptWritten => ({
  ...by, old: place.old, new: place.new, at: place.at, line: place.line,
  before: text.slice(Math.max(0, place.at - AROUND), place.at),
  after: text.slice(place.at + place.old.length, place.at + place.old.length + AROUND),
});

/** The text with a written change taken back, however the rest of the file moved since; only where the change stands exactly once. */
export function changeUndone(text: string, written: PromptWritten): { text: string } | PromptNo {
  const whole = written.before + written.new + written.after, start = written.at - written.before.length;
  const place = text.startsWith(whole, start) ? { at: start } : onlyPlace(text, whole);
  if (!('at' in place)) return { why: place.count === 0 ? 'the file changed around the written words since' : 'the written words stand more than once in the file' };
  const at = place.at + written.before.length;
  return { text: text.slice(0, at) + written.old + text.slice(at + written.new.length) };
}
