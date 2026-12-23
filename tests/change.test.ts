import { describe, expect, it } from 'vitest';
import { changeApplied, changePlace, changeUndone, changeWritten, isPromptFile } from '../plugins/fix-your-prompt-files/src/change';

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
    ['the file as written', after, { text: before }],
    ['the change moved down', `new top\n${after}`, { text: `new top\n${before}` }],
    ['the words around it changed', after.replace('here', 'there'), { why: 'the file changed around the written words since' }],
    ['it stands twice', `x${after}${after}`, { why: 'the written words stand more than once in the file' }],
  ])('%s', (_name, text, expected) => { expect(changeUndone(text, written)).toEqual(expected); });
});
