import { describe, expect, it } from 'vitest';
import type { PromptCheck, PromptEntry } from '../plugins/fix-your-prompt-files/contract';
import { cardRows, listParts, quietRows, quietText } from '../plugins/fix-your-prompt-files/src/list';
import { changeParts, changeRows } from '../plugins/fix-your-prompt-files/src/marked';
import { isPress, rowWidth, type Row } from '../plugins/fix-your-prompt-files/src/node';
import { fileNames, noticeOf, type NoticeInput } from '../plugins/fix-your-prompt-files/src/notice';
import { cutEnd, cutRows, cutStart, cutWords, widthOf, wrap } from '../plugins/fix-your-prompt-files/src/text';

const ORDER = 'Every report is a Markdown file in `docs/reports/`; no report is written in another format.';
const OLD = 'no report is written in another format.', NEW = 'no report is written in another format, except where a command names its own file.';
const F_OLD = 'Write the list to `report.txt` at the repository root, as plain text, never Markdown.', F_NEW = 'Write the list to a new Markdown file in `docs/reports/`.';
const entry = (over: Partial<PromptEntry> = {}): PromptEntry => ({
  version: 1, id: 'e1', kind: 'conflict', first: 0, last: 0, times: 1, isSeen: false, state: 'open', why: 'You typed this command for this very task, so it is the more specific order.',
  sides: {
    followed: { source: '/size-report', path: '/w/.claude/commands/size-report.md', order: F_OLD, isQuoted: true, isOldFound: true, change: { old: F_OLD, new: F_NEW } },
    ignored: { source: 'CLAUDE.md', path: '/w/CLAUDE.md', order: ORDER, isQuoted: true, isOldFound: true, change: { old: OLD, new: NEW } },
  },
  ...over,
});
const long = (): PromptEntry => {
  const one = entry(), stretch = (text: string) => `${text} `.repeat(3).trim();
  for (const side of [one.sides.followed!, one.sides.ignored!]) { side.order = stretch(ORDER); side.change = { old: stretch(ORDER), new: stretch(NEW) }; }
  return one;
};
const written = (real = '/w/CLAUDE.md', next = NEW): PromptEntry => entry({ state: 'fixed', written: { side: 'ignored', real, old: OLD, new: next, before: '', after: '', at: 0, line: 3, when: 0 } });
const checks: Record<string, PromptCheck> = { 'e1/followed': { isReady: true, line: 5, real: 'x' }, 'e1/ignored': { isReady: true, line: 3, real: 'y' } };
const pathOf = (path: string) => path.replace('/w/', '');
const draw = (columns: number, rows: number, over: Partial<NoticeInput> = {}): Row[] => noticeOf({ entry: entry(), checks, columns, rows, waiting: 1, open: 3, pathOf, ...over });
const textOf = (row: Row) => row.map((part) => (isPress(part) ? `${part.hotkey === undefined ? '' : `${part.hotkey}: `}${part.spans.map((span) => span.text).join('')}` : part.text)).join('');
const lines = (rows: readonly Row[]) => rows.map((row) => textOf(row).trimEnd());
const spoken = (rows: readonly Row[]) => lines(rows).map((line) => line.replace(/^▎\s*/, '')).join(' ').replace(/\s+/g, ' ');
const presses = (rows: readonly Row[]) => rows.flatMap((row) => row.filter(isPress).map((part) => `${part.hotkey}:${part.press.does}${'side' in part.press ? `/${part.press.side}` : ''}`));
const spans = (rows: readonly Row[]) => rows.flatMap((row) => row.flatMap((part) => (isPress(part) ? part.spans : [part])));

describe('the change is marked word by word', () => {
  it.each([
    ['words added', OLD, NEW],
    ['words replaced', F_OLD, F_NEW],
    ['line breaks', 'a b\nc d', 'a b\n\nc e'],
    ['all gone', 'drop me', ''],
    ['all new', '', 'come in'],
    ['nothing changed', 'same text.', 'same text.'],
    ['spacing alone', 'a  b', 'a b'],
    ['wide letters and marks', '日本語 (old)!', '日本語 (new)?'],
    ['nothing shared', 'one two three', 'vier fünf'],
  ])('%s: the parts give back both texts', (_name, old, next) => {
    const parts = changeParts(old, next);
    expect(parts.filter((part) => part.kind !== 'add').map((part) => part.text).join('')).toBe(old);
    expect(parts.filter((part) => part.kind !== 'drop').map((part) => part.text).join('')).toBe(next);
  });
  it.each([
    ['added words only', OLD, NEW, [['keep', 'no report is written in another format'], ['add', ', except where a command names its own file'], ['keep', '.']]],
    ['one word between two changes joins them', 'run the old slow tests', 'run the new fast tests', [['keep', 'run the '], ['drop', 'old slow'], ['add', 'new fast'], ['keep', ' tests']]],
    ['a kept single word is taken into the change', 'go red then blue now', 'go tan then gold now', [['keep', 'go '], ['drop', 'red then blue'], ['add', 'tan then gold'], ['keep', ' now']]],
    ['two kept words hold two changes apart', 'go red and then blue', 'go tan and then gold', [['keep', 'go '], ['drop', 'red'], ['add', 'tan'], ['keep', ' and then '], ['drop', 'blue'], ['add', 'gold']]],
  ])('%s', (_name, old, next, expected) => { expect(changeParts(old, next).map((part) => [part.kind, part.text])).toEqual(expected); });
  it('draws kept words dim, gone words struck in error, new words bold in success, apart from each other', () => {
    expect(changeRows({ old: 'run the old tests', new: 'run the new tests' }, 80)).toEqual([[
      { text: 'run', isDim: true }, { text: ' ', isDim: true }, { text: 'the', isDim: true }, { text: ' ', isDim: true },
      { text: 'old', color: 'error', isStruck: true }, { text: ' ' }, { text: 'new', color: 'success', isBold: true },
      { text: ' ', isDim: true }, { text: 'tests', isDim: true },
    ]]);
  });
  const words = (shared: number) => Array.from({ length: 20 }, (_, i) => (i < shared ? `s${i}` : `n${i}`)).join(' ');
  const base = Array.from({ length: 20 }, (_, i) => (i < 7 ? `s${i}` : `o${i}`)).join(' ');
  it.each([
    ['7 of 20 words shared: one sentence', { old: base, new: words(7) }, false],
    ['6 of 20 words shared: two blocks', { old: base, new: words(6) }, true],
    ['a line break: two blocks', { old: 'keep this\nand this', new: 'keep this\nand that' }, true],
  ])('%s', (_name, change, isBlocks) => { expect(lines(changeRows(change, 200))[0]!.startsWith('- ')).toBe(isBlocks); });
  it('stands as two blocks, and says so where the words only go', () => {
    expect(lines(changeRows({ old: 'alpha beta', new: 'gamma' }, 40))).toEqual(['- alpha beta', '+ gamma']);
    expect(lines(changeRows({ old: 'alpha beta', new: ' ' }, 40))).toEqual(['- alpha beta', '+ (nothing: the words go)']);
  });
});

describe('the notice', () => {
  it('reads as the design has it', () => {
    expect(lines(draw(150, 30))).toEqual([
      '▎ Two prompts disagree  Claude had to pick one.',
      '▎',
      '▎ followed   .claude/commands/size-report.md:5',
      '▎            Write the list to `report.txt` at the repository root, as plain text, never Markdown.',
      '▎            because: You typed this command for this very task, so it is the more specific order.',
      '▎',
      '▎ ignored    CLAUDE.md:3',
      '▎            Every report is a Markdown file in `docs/reports/`; no report is written in another',
      '▎            format.',
      '▎',
      '▎ Was that right?',
      '▎ a:  Yes, fix CLAUDE.md',
      '▎            no report is written in another format, except where a command names its own file.',
      '▎ b:  No, fix size-report.md',
      '▎            Write the list to `report.txt` at the repository root, as plain text, never Markdown a',
      '▎            new Markdown file in `docs/reports/`.',
      '▎',
      '▎ x:  dismiss   l:  all 3 open    click, or ctrl+x tab and the letter',
    ]);
  });
  it('takes its colours from the theme alone, the bar saying the state', () => {
    for (const [rows, tone] of [[draw(150, 30), 'warning'], [draw(150, 30, { entry: written() }), 'success']] as const) {
      expect(new Set(rows.map((row) => (row[0] as { color: string }).color))).toEqual(new Set([tone]));
      expect(spans(rows).filter((span) => span.color !== undefined && !['warning', 'success', 'error'].includes(span.color))).toEqual([]);
    }
  });
  it.each([
    ['the sub-agent', { entry: entry({ agent: 'Explore' }), waiting: 2 }, '▎ Two prompts disagree  The Explore agent had to pick one. · 1 of 2'],
    ['one open entry', { open: 1 }, '▎ Two prompts disagree  Claude had to pick one.'],
  ])('its title names %s', (_name, over, expected) => { expect(lines(draw(150, 30, over))[0]).toBe(expected); });
  it('cuts no order at more than 100 cells of text, and gives a label its own row under 60 columns', () => {
    for (const row of draw(400, 60, { entry: long() })) expect(rowWidth(row)).toBeLessThanOrEqual(102);
    expect(lines(draw(60, 60))).toContain('▎ followed   .claude/commands/size-report.md:5');
    expect(lines(draw(59, 60))).toEqual(expect.arrayContaining(['▎ followed', '▎ .claude/commands/size-report.md:5']));
  });

  const cases: [string, PromptEntry][] = [['short', entry()], ['long', long()], ['agent', entry({ agent: 'general-purpose' })], ['fixed', written()], ['fixed in a plugin copy', written('/h/.claude/plugins/cache/x/y.md')], ['moved', { ...written(), moved: true }]];
  it.each([150, 100, 70, 60, 59, 45].flatMap((columns) => [30, 16, 10, 6].flatMap((rows) => cases.map(([name, one]) => [name, columns, rows, one] as const))))('%s fits %i columns by %i rows, writing only under the whole change', (_name, columns, rows, one) => {
    const drawn = draw(columns, rows, { entry: one });
    expect(drawn.length).toBeLessThanOrEqual(rows);
    for (const row of drawn) expect(rowWidth(row)).toBeLessThanOrEqual(columns);
    const said = spans(drawn).map((span) => span.text).join('').replace(/\s+/g, '');
    for (const part of drawn.flatMap((row) => row.filter(isPress))) {
      if (part.press.does !== 'write') continue;
      // The whole change the press writes is on screen, unbroken: unwrapped, then matched with all white space gone.
      const change = changeRows(part.press.drawn!, 10_000).flatMap((row) => spans([row]).map((span) => span.text)).join('').replace(/\s+/g, '');
      expect(said.replace(/▎/g, '')).toContain(change);
    }
  });

  it.each([
    [30, ['blank', 'why', 'order', 'change']],
    [17, ['why', 'order', 'change']],
    [13, ['order', 'change']],
    [12, ['change']],
    [9, []],
    [6, []],
  ])('at %i rows it still has %j', (rows, kept) => {
    const drawn = draw(150, rows), text = lines(drawn).join('\n');
    expect(['blank', 'why', 'order', 'change'].filter((part) => ({ blank: lines(drawn).includes('▎'), why: text.includes('because:'), order: text.includes('Markdown file in `docs/reports/`; no report is written in another\n'), change: presses(drawn).includes('a:write/ignored') })[part])).toEqual(kept);
  });
  it.each<[string, Row[], string[]]>([
    ['room for all', draw(150, 30), ['a:write/ignored', 'b:write/followed', 'x:dismiss', 'l:list']],
    ['no room for the changes', draw(150, 9), ['a:turn/ignored', 'b:turn/followed', 'x:dismiss', 'l:list']],
    ['the shortest', draw(150, 6), ['x:dismiss', 'a:turn/ignored', 'l:open']],
    ['turned to one side', draw(75, 7, { turned: 'ignored' }), ['a:write/ignored', 'b:turn/followed', 'x:back']],
    ['turned, longer than the room', draw(75, 7, { turned: 'ignored', entry: long() }), ['l:open', 'b:turn/followed', 'x:back']],
    ['fixed', draw(105, 15, { entry: written() }), ['x:dismiss', 'u:undo', 'l:list']],
    ['moved since its fix', draw(105, 40, { entry: { ...written(), moved: true } }), ['x:dismiss', 'l:list']],
  ])('%s', (_name, rows, expected) => { expect(presses(rows)).toEqual(expected); });
  it('says See the fix where the change is not drawn', () => {
    expect(lines(draw(150, 9))).toEqual(expect.arrayContaining(['▎ a:  See the fix…   CLAUDE.md', '▎ b:  See the fix…   size-report.md']));
  });
  it('says why it cannot be written, and offers the words', () => {
    const rows = draw(150, 30, { checks: { ...checks, 'e1/ignored': { isReady: false, why: 'no file found for “x”' } } });
    expect(presses(rows)).toContain('a:copy/ignored');
    expect(lines(rows)).toEqual(expect.arrayContaining(['▎ a:  Yes, copy the new words', '▎            cannot write it: no file found for “x”']));
  });
  it.each([['the notice', {}], ['the turned notice', { turned: 'ignored' as const }], ['the fixed notice', { entry: written() }]])('a refused press is read whole on %s', (_name, over) => {
    const said = 'Not written: the file changed just now. Press again.';
    for (const [columns, rows] of [[75, 7], [50, 12]] as const) {
      const drawn = draw(columns, rows, { ...over, said });
      expect(spoken(drawn)).toContain(said);
      expect(drawn.length).toBeLessThanOrEqual(rows);
    }
  });
  it('after a press says where, what and that Claude knows', () => {
    expect(lines(draw(150, 30, { entry: written(), open: 2 }))).toEqual([
      '▎ Fixed  CLAUDE.md:3',
      '▎ no report is written in another format, except where a command names its own file.',
      '▎ Claude knows it now, and new chats load it.',
      '▎',
      '▎ x:  done   u:  undo   l:  all 2 open    click, or ctrl+x tab and the letter',
    ]);
    expect(lines(draw(150, 30, { entry: written(), waiting: 2 })).at(-1)).toContain('x:  next conflict ');
  });
  it('keeps the plugin-copy warning and undo where the change is cut', () => {
    const rows = draw(50, 6, { entry: written('/h/.claude/plugins/cache/x/y.md', ORDER.repeat(6)) });
    expect(spoken(rows)).toContain('A plugin’s installed copy: its next update writes over this.');
    expect(spoken(rows)).toContain('… more in the list');
    expect(presses(rows)).toEqual(['x:dismiss', 'u:undo', 'l:list']);
  });
});

it.each<[string, string, string, Record<string, string>]>([
  ['different names', '/w/a/size-report.md', '/w/CLAUDE.md', { followed: 'size-report.md', ignored: 'CLAUDE.md' }],
  ['one name twice', '/w/pkg/CLAUDE.md', '/w/CLAUDE.md', { followed: 'pkg/CLAUDE.md', ignored: 'CLAUDE.md' }],
  ['two parents deep', '/w/a/x/CLAUDE.md', '/w/b/x/CLAUDE.md', { followed: 'a/x/CLAUDE.md', ignored: 'b/x/CLAUDE.md' }],
  ['one file twice', '/w/a/CLAUDE.md', '/w/a/CLAUDE.md', { followed: 'CLAUDE.md', ignored: 'CLAUDE.md' }],
  ['a skill', '/w/s/tidy/SKILL.md', '/w/CLAUDE.md', { followed: 'tidy/SKILL.md', ignored: 'CLAUDE.md' }],
])('a button names its file: %s', (_name, one, two, expected) => {
  const each = entry();
  each.sides.followed!.path = one;
  each.sides.ignored!.path = two;
  expect(fileNames(each, pathOf)).toEqual(expected);
});

describe('the other places', () => {
  const wording = (): PromptEntry => entry({ kind: 'wording', sides: { wording: { source: 'gitter.md', path: '/w/gitter.md', order: 'before any commit on develop the brief states the branch and why', isQuoted: true, isOldFound: true, change: { old: 'the brief', new: 'the whole brief' } } } });
  it.each([
    ['met again', quietRows(entry(), quietText(entry(), false, pathOf), 150, true), ['▎ Prompts disagree again  size-report.md won over CLAUDE.md  x:  clear']],
    ['the other way', quietRows(entry(), quietText(entry(), true, pathOf), 150, false), ['▎ Prompts disagree again  the other way: size-report.md won over CLAUDE.md   clear']],
    ['better words', quietRows(wording(), quietText(wording(), false, pathOf), 70, true), ['▎ Better words  gitter.md · before any commit on develop…  x:  clear']],
    ['in a narrow window', quietRows(entry(), quietText(entry(), false, pathOf), 45, true), ['▎ Prompts disagree again', '▎ size-report.md won over', '▎ CLAUDE.md  x:  clear']],
  ])('the quiet line: %s', (_name, rows, expected) => { expect(lines(rows)).toEqual(expected); });
  it('the card draws the same bar and labels', () => {
    expect(lines(cardRows(entry(), 70, pathOf))).toEqual([
      '▎ Two prompts disagree  not fixed yet',
      '▎ followed   .claude/commands/size-report.md',
      '▎            Write the list to `report.txt` at the repository root, as',
      '▎            plain text, never Markdown.',
      '▎ ignored    CLAUDE.md',
      '▎            Every report is a Markdown file in `docs/reports/`; no',
      '▎            report is written in another format.',
    ]);
  });
  it('a closed entry names its skill and the agent that met it', () => {
    const one = written('/w/s/tidy/SKILL.md');
    const rows = listParts({ entries: [{ ...one, agent: 'Explore' }], open: 'e1', checks, said: {}, columns: 120, now: 0, pathOf, unread: 0 }).map((part) => part.row);
    expect(lines(rows)[2]).toContain('· fixed in tidy/SKILL.md:3');
    expect(lines(rows)).toContain('▎ met by the Explore agent');
  });
  it('an opened entry of the list is the notice without its footer', () => {
    const rows = listParts({ entries: [entry()], open: 'e1', checks, said: {}, columns: 120, now: 0, pathOf, unread: 0 }).map((part) => part.row);
    expect(lines(rows).slice(3, -1)).toEqual(lines(draw(120, 40)).slice(0, -2));
    const opened = listParts({ entries: [wording()], open: 'e1', checks: { 'e1/wording': { isReady: true, line: 2, real: 'z' } }, said: {}, columns: 120, now: 0, pathOf, unread: 0 }).map((part) => part.row);
    expect(lines(opened).slice(3, -1)).toEqual(['▎ Better words  gitter.md:2', '▎ before any commit on develop the brief states the branch and why', '▎ a:  Fix gitter.md', '▎ the whole brief']);
  });
});

it.each([
  ['wrap at spaces', wrap('one two three', 7), ['one two', 'three']],
  ['wrap a long word', wrap('abcdefgh', 3), ['abc', 'def', 'gh']],
  ['wrap wide letters', wrap('日本語', 4), ['日本', '語']],
  ['show a hidden character', wrap('a\u202eb', 9), ['a\ufffdb']],
  ['cut an end', cutEnd('abcdef', 4), 'abc…'],
  ['cut at a word', cutWords('one two three', 10), 'one two…'],
  ['cut rows at a word', cutRows(['one two', 'three'], 1, 7), ['one…']],
  ['cut a path from its start', cutStart('a/b/file.md', 8), '…file.md'],
  ['cut a path at a folder', cutStart('.claude/commands/size.md', 20), '…/commands/size.md'],
  ['keep a whole folder', cutStart('/repo/b/CLAUDE.md:3', 14), '…b/CLAUDE.md:3'],
  ['measure wide and marked letters', widthOf('日e\u0301'), 3],
])('%s', (_name, got, expected) => { expect(got).toEqual(expected); });
