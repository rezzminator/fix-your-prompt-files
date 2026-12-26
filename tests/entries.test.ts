import { describe, expect, it } from 'vitest';
import type { PromptEntry, PromptSide } from '../plugins/fix-your-prompt-files/contract';
import { ENTRIES_CAP, entriesSorted, entriesStale, entryAgain, entryIsGone, entryMet, entryNew, entryParse, type PromptFinding } from '../plugins/fix-your-prompt-files/src/entries';

const side = (path: string | undefined, order: string, old = order, over: Partial<PromptSide> = {}): PromptSide => ({ source: path ?? 'system prompt', ...(path === undefined ? {} : { path }), order, isQuoted: true, isOldFound: true, change: { old, new: 'better' }, ...over });
const A = side('/w/a.md', 'every report is a Markdown file'), B = side('/w/b.md', 'write the list as plain text');
const conflict: PromptFinding = { kind: 'conflict', why: 'typed', sides: { followed: A, ignored: B } };
const entry = entryNew('id-1', conflict, 100);

describe('a finding met again is the listed entry', () => {
  it.each<[string, PromptFinding, { id: string; isOther: boolean } | undefined]>([
    ['the same way', conflict, { id: 'id-1', isOther: false }],
    ['the other way', { ...conflict, sides: { followed: B, ignored: A } }, { id: 'id-1', isOther: true }],
    ['a part of the quote, cased and punctuated apart', { ...conflict, sides: { followed: side('/w/a.md', 'Report is a markdown FILE.'), ignored: B } }, { id: 'id-1', isOther: false }],
    ['half of its words', { ...conflict, sides: { followed: side('/w/a.md', 'every report whatever else'), ignored: B } }, undefined],
    ['another file', { ...conflict, sides: { followed: side('/w/c.md', A.order), ignored: B } }, undefined],
    ['another kind', { kind: 'wording', why: '', sides: { wording: A } }, undefined],
  ])('%s', (_name, finding, expected) => {
    const met = entryMet([entry], finding);
    expect(met && { id: met.entry.id, isOther: met.isOther }).toEqual(expected);
  });
  const tabs = { followed: side('/w/a.md', 'Never use tabs in code'), ignored: side('/w/b.md', 'Always use tabs in code') };
  const emojis = { followed: side('/w/a.md', 'Never use emojis in code'), ignored: side('/w/b.md', 'Always use emojis in code') };
  const unfiled: PromptFinding = { kind: 'conflict', why: '', sides: { followed: A, ignored: side(undefined, 'Answer in one line.', '') } };
  const unfiledAs = (followed: PromptSide, order: string, source = 'system prompt'): PromptFinding => ({ kind: 'conflict', why: '', sides: { followed, ignored: side(undefined, order, '', { source }) } });
  const linked = (path: string): PromptFinding => ({ kind: 'conflict', why: '', sides: { followed: { ...side(path, A.order), real: '/store/a.md' }, ignored: B } });
  it.each<[string, PromptFinding, PromptFinding, boolean]>([
    ['another conflict in the same two files', { ...conflict, sides: tabs }, { ...conflict, sides: emojis }, false],
    ['a side with no file, met again', unfiled, unfiled, true],
    ['the same words from another source with no file', unfiled, unfiledAs(A, 'Answer in one line.', '/other'), true],
    ['the same order with no file against another prompt', unfiled, unfiledAs(side(undefined, 'Write a report file.'), 'Answer in one line.', '/other'), true],
    ['six words of a longer order with no file', unfiledAs(A, 'Do not write report or summary files.'), unfiledAs(B, 'not write report or summary files', '/other'), true],
    ['five words of a longer order with no file', unfiledAs(A, 'Do not write report or summary files.'), unfiledAs(B, 'write report or summary files', '/other'), false],
    ['a short order with no file inside another', unfiled, unfiledAs(B, 'in one line', '/other'), false],
    ['another order with no file, against the same prompt', unfiled, unfiledAs(A, 'Answer in French.'), false],
    ['the same order with no file, then quoted from a file', unfiled, { ...unfiled, sides: { followed: B, ignored: side('/w/c.md', 'Answer in one line.') } }, false],
    ['the same order from a file, then quoted with no file', { ...unfiled, sides: { followed: B, ignored: side('/w/c.md', 'Answer in one line.') } }, unfiled, false],
    ['one file under two names', linked('/w/a.md'), linked('/w/link.md'), true],
  ])('%s', (_name, listed, finding, isMet) => { expect(entryMet([entryNew('n', listed, 1)], finding) !== undefined).toBe(isMet); });
  it.each(['fixed', 'gone'] as const)('is not a closed one: %s', (state) => { expect(entryMet([{ ...entry, state }], conflict)).toBeUndefined(); });
  it('counts, and keeps when it was first met', () => {
    expect(entryAgain({ ...entry, agent: 'Explore', isSeen: true }, { ...conflict, why: 'newer' }, 300)).toEqual({ ...entry, isSeen: true, why: 'newer', last: 300, times: 2 });
  });
});

describe('a suggestion', () => {
  const idea = (change: string, old = ''): PromptFinding => ({ kind: 'wording', why: '', sides: { wording: side('/w/a.md', `${change} It would have saved: x`, old, { idea: { goal: 'g', friction: 'f', change, saves: 'x' } }) } });
  it.each<[string, PromptFinding, PromptFinding, boolean]>([
    ['the same change, whatever it saved', idea('Name the folder.'), { ...idea('Name the folder.'), sides: { wording: { ...idea('Name the folder.').sides.wording!, order: 'else' } } }, true],
    ['another change to one file', idea('Name the folder.'), idea('Drop step two.'), false],
    ['the same words to replace', idea('Name the folder.', 'the old words'), idea('Say where.', 'the old words'), true],
  ])('is met again by %s', (_name, listed, finding, isMet) => { expect(entryMet([entryNew('n', listed, 1)], finding) !== undefined).toBe(isMet); });
  it('reads back as written, and one with a part missing is refused', () => {
    const one = entryNew('n', idea('Name the folder.'), 1), { saves: _, ...part } = one.sides.wording!.idea!;
    expect(entryParse(JSON.stringify(one))).toEqual(one);
    expect(entryParse(JSON.stringify({ ...one, sides: { wording: { ...one.sides.wording, idea: part } } }))).toBeUndefined();
  });
  it("one reflection's entries stand in the order their ids were given", () => {
    expect(entriesSorted(['z-1a', 'z-0b', 'z-2c'].map((id) => entryNew(id, idea(id), 5))).map((one) => one.id)).toEqual(['z-0b', 'z-1a', 'z-2c']);
  });
});

describe('an entry closes when a quoted text is gone', () => {
  const texts = (a: string | null | undefined, b: string | null | undefined = B.order) => new Map([['/w/a.md', a], ['/w/b.md', b]]);
  it.each<[string, PromptEntry, ReturnType<typeof texts>, boolean]>([
    ['both stand', entry, texts(`x ${A.order} y`), false],
    ['a line broken inside the quote', entry, texts('every report\n  is a Markdown file'), false],
    ['one is gone', entry, texts('nothing'), true],
    ['the file is gone', entry, texts(null), true],
    ['the ignored quote alone is gone', entry, texts(A.order, 'nothing'), true],
    ['a wording whose words are gone', entryNew('w', { kind: 'wording', why: '', sides: { wording: A } }, 1), texts('nothing'), true],
    ['a wording whose words stand', entryNew('w', { kind: 'wording', why: '', sides: { wording: A } }, 1), texts(A.order), false],
    ['the file could not be read', entry, texts(undefined), false],
    ['a quote that never stood there', entryNew('x', { ...conflict, sides: { followed: { ...A, isQuoted: false, isOldFound: false }, ignored: B } }, 1), texts('nothing'), false],
    ['a side with no file', entryNew('x', { ...conflict, sides: { followed: side(undefined, 'an order'), ignored: B } }, 1), texts('nothing'), false],
  ])('%s', (_name, one, files, expected) => { expect(entryIsGone(one, files)).toBe(expected); });
});

describe('an entry file', () => {
  it.each(['open', 'fixed', 'gone', 'handed'] as const)('reads back as written: %s', (state) => { expect(entryParse(JSON.stringify({ ...entry, state }))).toEqual({ ...entry, state }); });
  it('handed to Claude and met again is open again, and stays quiet', () => {
    const handed = { ...entry, state: 'handed' as const, isSeen: true };
    expect(entryMet([handed], conflict)).toEqual({ entry: handed, isOther: false });
    expect(entryAgain(handed, conflict, 200)).toEqual({ ...entry, isSeen: true, last: 200, times: 2 });
  });
  it.each([['not JSON', '{'], ['null', 'null'], ['another version', JSON.stringify({ ...entry, version: 2 })], ['a path for an id', JSON.stringify({ ...entry, id: '../x' })], ['a side missing', JSON.stringify({ ...entry, sides: { followed: A } })], ['another state', JSON.stringify({ ...entry, state: 'x' })], ['a written change with no file', JSON.stringify({ ...entry, state: 'fixed', written: { side: 'ignored', old: 'a', new: 'b', before: '', after: '', at: 0, line: 1, when: 1 } })]])('%s is refused', (_name, text) => { expect(entryParse(text)).toBeUndefined(); });
});

it('drops entries closed for over thirty days, and those past the cap', () => {
  const day = 86_400_000, closed = (id: string, last: number): PromptEntry => ({ ...entry, id, state: 'gone', last });
  const old = (['fixed', 'handed'] as const).map((state): PromptEntry => ({ ...closed(state, day - 1), state }));
  expect(entriesStale([{ ...entry, last: 0 }, closed('on-the-day', day), closed('past-it', day - 1), ...old], 31 * day).map((one) => one.id).sort()).toEqual(['fixed', 'handed', 'past-it']);
  const many = Array.from({ length: ENTRIES_CAP + 1 }, (_, i) => ({ ...entry, id: `e${i}`, last: i }));
  expect(entriesStale(many, 1).map((one) => one.id)).toEqual(['e0']);
});
