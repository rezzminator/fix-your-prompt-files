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

const lineEnds = (text: string, end: '\n' | '\r\n'): string => text.replace(/\r\n/g, '\n').replace(/\n/g, end);

/** The line end used where `at` stands: the next one, else the one before. */
function endAt(text: string, at: number): '\n' | '\r\n' {
  const next = text.indexOf('\n', at), found = next < 0 ? text.lastIndexOf('\n') : next;
  return found > 0 && text[found - 1] === '\r' ? '\r\n' : '\n';
}

/** Where the change would land: only where its old words stand exactly once. The new words take the line ends of that place, not of the file at large. */
export function changePlace(text: string, change: { old: string; new: string }): PromptPlace | PromptNo {
  if (change.old.trim() === '') return { why: 'the suggestion quotes no words to replace' };
  if (lineEnds(change.old, '\n') === lineEnds(change.new, '\n')) return { why: 'the suggestion changes nothing' };
  const known = new Set(unseenOf(change.old));
  if (unseenOf(change.new).some((ch) => !known.has(ch))) return { why: 'the new words hold hidden characters' };
  for (const old of new Set([change.old, lineEnds(change.old, '\n'), lineEnds(change.old, '\r\n')])) {
    const place = onlyPlace(text, old);
    if ('at' in place) {
      const end = old.includes('\r\n') ? '\r\n' : old.includes('\n') ? '\n' : endAt(text, place.at);
      return { at: place.at, line: lineAt(text, place.at), old, new: lineEnds(change.new, end) };
    }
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

/** The text with a written change taken back, however the rest of the file moved since; only where the change provably
 * still stands, exactly once. */
export function changeUndone(text: string, written: PromptWritten): { text: string; at: number } | PromptNo {
  const whole = written.before + written.new + written.after, start = written.at - written.before.length;
  const place = text.startsWith(whole, start) ? { at: start } : onlyPlace(text, whole);
  if (!('at' in place)) return { why: place.count === 0 ? 'the file changed around the written words since' : 'the written words stand more than once in the file' };
  // Words that are part of the old ones (a deletion among them) stand in a restored file too: then the old words must
  // not stand here, and a change that reached an end of the file must still reach it.
  if (written.old.includes(written.new)) {
    const isMovedStart = written.before.length < AROUND && place.at !== 0, isMovedEnd = written.after.length < AROUND && place.at + whole.length !== text.length;
    if (text.startsWith(written.before + written.old + written.after, place.at) || isMovedStart || isMovedEnd) return { why: 'the old words stand there again, or the file changed around the written words since' };
  }
  const at = place.at + written.before.length;
  return { text: text.slice(0, at) + written.old + text.slice(at + written.new.length), at };
}

/** What became of a written change: its words stand, the old ones are back, or the text there is neither now. */
export function writtenState(text: string, written: PromptWritten): 'stands' | 'back' | 'moved' {
  if (!('why' in changeUndone(text, written))) return 'stands';
  if (text.includes(written.before + written.old + written.after)) return 'back';
  // The longer of the two first: the shorter may be part of it.
  const forms = [['stands', written.new], ['back', written.old]] as const;
  return [...forms].sort((a, b) => b[1].length - a[1].length).find(([, words]) => words !== '' && text.includes(words))?.[0] ?? 'moved';
}
