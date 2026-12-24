import { describe, expect, it } from 'vitest';
import { changeApplied, changePlace, changeUndone, changeWritten, isPromptFile, writtenState } from '../plugins/fix-your-prompt-files/src/change';

const by = { side: 'ignored' as const, real: '/w/a.md', when: 5 };
const place = (text: string, old: string, next: string) => changePlace(text, { old, new: next });

describe('a change is written only where its old words stand exactly once', () => {
  it.each([
    ['once, on the second line', 'one\ntwo\n', 'two', 'three', { at: 4, line: 2, old: 'two', new: 'three' }],
    ['twice', 'two two', 'two', 'three', { why: 'the old words stand more than once in the file' }],
    ['twice, overlapping', 'aaa', 'aa', 'b', { why: 'the old words stand more than once in the file' }],
    ['not at all', 'one', 'two', 'three', { why: 'the old words are not in the file, word for word' }],
    ['no old words', 'one', ' ', 'three', { why: 'the suggestion quotes no words to replace' }],
    ['the same words', 'one', 'one', 'one', { why: 'the suggestion changes nothing' }],
    ['a hidden character comes in', 'one', 'one', 'o\u202ene', { why: 'the new words hold hidden characters' }],
    ['a hidden character that stood there', 'o\u200bne', 'o\u200bne', 'o\u200bn', { at: 0, line: 1, old: 'o\u200bne', new: 'o\u200bn' }],
    ['CRLF line ends', 'a\r\nb\r\n', 'a\nb', 'c\nd', { at: 0, line: 1, old: 'a\r\nb', new: 'c\r\nd' }],
    ['a tag character comes in', 'one', 'one', 'one\u{e0041}', { why: 'the new words hold hidden characters' }],
    ['a soft hyphen comes in', 'one', 'one', 'o\u00adne', { why: 'the new words hold hidden characters' }],
    ['a joiner between letters', 'one', 'one', 'o\u200dne', { why: 'the new words hold hidden characters' }],
    ['a joiner between two emoji', 'one', 'one', '\u{1f469}\u200d\u{1f4bb}', { at: 0, line: 1, old: 'one', new: '\u{1f469}\u200d\u{1f4bb}' }],
    ['one CRLF far from a part with LF', 'h\r\nm\nn\n', 'm', 'c\nd', { at: 3, line: 2, old: 'm', new: 'c\nd' }],
    ['CRLF in the new words of an LF file', 'a\n', 'a', 'b\r\nc', { at: 0, line: 1, old: 'a', new: 'b\nc' }],
    ['the words go', 'keep drop', ' drop', '', { at: 4, line: 1, old: ' drop', new: '' }],
  ])('%s', (_name, text, old, next, expected) => { expect(place(text, old, next)).toEqual(expected); });

  it.each([['/w/a.md', true], ['/w/a.MDC', true], ['/w/a.txt', true], ['/w/a.sh', false], ['/w/md', false]])('%s is a prompt file: %s', (path, expected) => { expect(isPromptFile(path)).toBe(expected); });
});

describe('a written change is taken back', () => {
  const before = 'head\nsay A here\ntail\n', at = place(before, 'A', 'B');
  if ('why' in at) throw new Error(at.why);
  const after = changeApplied(before, at), written = changeWritten(before, at, by);
  it('is applied and recorded', () => {
    expect(after).toBe('head\nsay B here\ntail\n');
    expect(written).toEqual({ side: 'ignored', real: '/w/a.md', when: 5, old: 'A', new: 'B', at: 9, line: 2, before: 'head\nsay ', after: ' here\ntail\n' });
  });
  it.each([
    ['the file as written', after, { text: before, at: 9 }],
    ['the change moved down', `new top\n${after}`, { text: `new top\n${before}`, at: 17 }],
    ['the words around it changed', after.replace('here', 'there'), { why: 'the file changed around the written words since' }],
    ['it stands twice', `x${after}${after}`, { why: 'the written words stand more than once in the file' }],
  ])('%s', (_name, text, expected) => { expect(changeUndone(text, written)).toEqual(expected); });
});

describe('a change that left words of the old ones is taken back only while it stands', () => {
  const made = (before: string, old: string, next: string) => {
    const at = place(before, old, next);
    if ('why' in at) throw new Error(at.why);
    return { after: changeApplied(before, at), written: changeWritten(before, at, by) };
  };
  const RESTORED = 'the old words stand there again, or the file changed around the written words since';
  it.each([
    ['a deletion at the end, restored by hand', 'keep drop', ' drop', ''],
    ['a deletion at the start, restored by hand', 'drop keep', 'drop ', ''],
    ['the new words begin the old ones, at the end', 'say this twice', 'this twice', 'this'],
  ])('%s', (_name, before, old, next) => {
    const { after, written } = made(before, old, next);
    expect(changeUndone(after, written)).toMatchObject({ text: before });
    expect(changeUndone(before, written)).toEqual({ why: RESTORED });
    expect([writtenState(after, written), writtenState(before, written)]).toEqual(['stands', 'back']);
  });
  it('is neither once both texts are gone', () => { expect(writtenState('other', made('say A', 'A', 'B').written)).toBe('moved'); });
});
