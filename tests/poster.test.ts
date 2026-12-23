import { describe, expect, it } from 'vitest';
import type { PromptEntry } from '../plugins/fix-your-prompt-files/contract';
import { headlinePixels, pixelRuns } from '../plugins/fix-your-prompt-files/src/headline';
import { isPress, rowWidth, type Row } from '../plugins/fix-your-prompt-files/src/node';
import { posterOf, type Poster } from '../plugins/fix-your-prompt-files/src/poster';
import { cutEnd, cutStart, widthOf, wrap } from '../plugins/fix-your-prompt-files/src/text';

const LONG = 'Every report is a Markdown file in the reports folder; no report is written in another format or another place.';
const entry = (stretch = 1): PromptEntry => ({
  version: 1, id: 'e1', kind: 'conflict', first: 0, last: 0, times: 1, isSeen: false, state: 'open', why: 'You typed this command for this very task, so it is the more specific order.',
  sides: {
    followed: { source: '/size-report', path: '/w/.claude/commands/size-report.md', order: 'Write the list to report.txt at the root, as plain text, never Markdown.', isQuoted: true, isOldFound: true, change: { old: 'as plain text, never Markdown.', new: 'as Markdown. '.repeat(stretch).trim() } },
    ignored: { source: 'CLAUDE.md', path: '/w/CLAUDE.md', order: LONG, isQuoted: true, isOldFound: true, change: { old: 'another place.', new: 'another place, except where a command names its own file. '.repeat(stretch).trim() } },
  },
});
const mended = (): PromptEntry => ({ ...entry(), state: 'fixed', written: { side: 'ignored', real: '/w/CLAUDE.md', old: 'another place.', new: LONG, before: '', after: '', at: 0, line: 3, when: 0 } });
const checks = { 'e1/followed': { isReady: true, line: 5, real: 'x' }, 'e1/ignored': { isReady: true, line: 3, real: 'y' } } as const;
const draw = (columns: number, rows: number, one = entry(), turned?: 'followed' | 'ignored'): Poster => posterOf({ entry: one, checks, columns, rows, waiting: 1, open: 1, pathOf: (path) => path.replace('/w/', ''), ...(turned === undefined ? {} : { turned }) });
const tall = (poster: Poster): number => (poster.headline?.rows ?? 1) + (poster.isStacked ? poster.slabs.reduce((sum, slab) => sum + slab.rows.length, 0) : poster.height) + 1;
const presses = (rows: readonly Row[]) => rows.flatMap((row) => row.filter(isPress).map((part) => `${part.hotkey}:${part.press.does}`));

/** The room above the prompt, as Claude Code gives it at each terminal size. */
const ROOMS: [string, number, number][] = [['80x24', 75, 7], ['110x40', 105, 15], ['200x50', 195, 20], ['406x80', 401, 35], ['a narrow one', 50, 12], ['a short wide one', 300, 7]];

describe('the poster fits the room it is given', () => {
  it.each(ROOMS.flatMap(([name, columns, rows]) => ([['a conflict', entry()], ['long changes', entry(12)], ['mended', mended()]] as const).map(([what, one]) => [name, what, columns, rows, one] as const)))('%s, %s', (_name, _what, columns, rows, one) => {
    const poster = draw(columns, rows, one);
    expect(tall(poster)).toBeLessThanOrEqual(rows);
    for (const slab of poster.slabs) for (const row of slab.rows) expect(rowWidth(row)).toBeLessThanOrEqual(slab.width - 4);
    expect(rowWidth(poster.footer)).toBeLessThanOrEqual(columns);
    if (!poster.isStacked) expect(poster.slabs.reduce((sum, slab) => sum + slab.width, poster.strip)).toBe(columns);
  });
  it.each([[75, 7, 3], [105, 15, 5], [195, 20, 9], [401, 35, 22]])('at %i by %i the headline is %i rows', (columns, rows, expected) => { expect(draw(columns, rows).headline?.rows).toBe(expected); });
});

describe('a change is offered for writing only under the whole of it', () => {
  it.each<[string, Poster, string[], string[]]>([
    ['room for both', draw(195, 20), ['b:write', 'a:write'], ['x:dismiss', 'l:list']],
    ['room for neither', draw(105, 15, entry(12)), ['b:turn', 'a:turn'], ['x:dismiss', 'l:list']],
    ['the shortest, its reason one press away', draw(75, 7), [], ['x:dismiss', 'a:turn', 'l:open']],
    ['turned to one side', draw(75, 7, entry(), 'ignored'), [], ['a:write', 'b:turn', 'x:back']],
    ['turned, and longer than the room', draw(75, 7, entry(12), 'ignored'), [], ['l:open', 'b:turn', 'x:back']],
    ['mended', draw(105, 15, mended()), [], ['x:dismiss', 'u:undo', 'l:list']],
  ])('%s', (_name, poster, onSlabs, below) => {
    expect(presses(poster.slabs.flatMap((slab) => slab.rows))).toEqual(onSlabs);
    expect(presses([poster.footer])).toEqual(below);
  });
  it('says why it cannot be written, and offers the words', () => {
    const poster = posterOf({ entry: entry(), checks: { ...checks, 'e1/ignored': { isReady: false, why: 'no file found for “x”' } }, columns: 195, rows: 24, waiting: 1, open: 1, pathOf: (path) => path });
    expect(poster.slabs[1]!.rows.flat().map((part) => ('text' in part ? part.text : ''))).toContain('cannot write it: no file found for “x”');
    expect(presses(poster.slabs[1]!.rows)).toEqual(['a:copy']);
  });
});

describe('the headline', () => {
  const head = draw(105, 15).headline!, count = (time: number, color: string) => headlinePixels(head, time).flat().filter((pixel) => pixel === color).length;
  it('starts whole and yellow, and ends split by the crack', () => {
    expect([count(0, '#ff3b1f'), count(1, '#ff3b1f') > 0]).toEqual([0, true]);
    expect(headlinePixels(head, 0).at(0)!.every((pixel) => pixel === '#ffc400')).toBe(true);
    expect([headlinePixels(head, 1)[0]![0], headlinePixels(head, 1)[0]!.at(-1)]).toEqual(['#ffc400', '#16130c']);
  });
  it('is drawn in rows of its full width', () => { expect(pixelRuns(headlinePixels(head, 1)).map((line) => line.reduce((sum, run) => sum + run.text.length, 0))).toEqual([105, 105, 105, 105, 105]); });
});

it.each([
  ['wrap at spaces', wrap('one two three', 7), ['one two', 'three']],
  ['wrap a long word', wrap('abcdefgh', 3), ['abc', 'def', 'gh']],
  ['wrap wide letters', wrap('日本語', 4), ['日本', '語']],
  ['show a hidden character', wrap('a\u202eb', 9), ['a\ufffdb']],
  ['cut an end', cutEnd('abcdef', 4), 'abc…'],
  ['cut a path from its start', cutStart('a/b/file.md', 8), '…file.md'],
  ['measure wide and marked letters', widthOf('日e\u0301'), 3],
])('%s', (_name, got, expected) => { expect(got).toEqual(expected); });

describe('a short or narrow window keeps every press and message in reach', () => {
  const said = 'Not written: the file changed just now. Press again.';
  const spoken = (rows: readonly Row[]) => rows.map((row) => row.map((part) => ('text' in part ? part.text : '')).join('').trim()).join(' ').replace(/\s+/g, ' ');
  const posed = (columns: number, rows: number, one: PromptEntry, over: { said?: string; turned?: 'ignored' }): Poster => posterOf({ entry: one, checks, columns, rows, waiting: 1, open: 1, pathOf: (path) => path, ...over });
  it.each([['huge', {}], ['turned', { turned: 'ignored' as const }]])('a refused press is read whole on the %s poster', (_name, over) => {
    for (const [columns, rows] of [[75, 7], [50, 12]] as const) {
      const poster = posed(columns, rows, entry(), { ...over, said });
      expect(spoken([...(poster.said ?? []), poster.footer])).toContain(said);
      expect(tall(poster) + (poster.said?.length ?? 0)).toBeLessThanOrEqual(rows);
    }
  });
  it('the turned poster keeps back inside its width', () => {
    const poster = posed(50, 12, entry(), { turned: 'ignored' });
    expect(presses([poster.footer])).toEqual(['a:write', 'b:turn', 'x:back']);
    expect(rowWidth(poster.footer)).toBeLessThanOrEqual(50);
  });
  it('a long written change keeps undo inside the band', () => {
    const one = mended(), poster = posed(50, 12, { ...one, written: { ...one.written!, new: LONG.repeat(6) } }, {});
    expect(presses([poster.footer])).toEqual(['x:dismiss', 'u:undo', 'l:list']);
    expect(tall(poster)).toBeLessThanOrEqual(12);
  });
});
