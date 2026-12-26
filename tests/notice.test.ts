import { describe, expect, it } from 'vitest';
import type { PromptCheck, PromptEntry } from '../plugins/fix-your-prompt-files/contract';
import { cardRows, listParts, listText, quietRows, quietText, seenParts } from '../plugins/fix-your-prompt-files/src/list';
import { changeParts, changeRows } from '../plugins/fix-your-prompt-files/src/marked';
import { isPress, rowWidth, type Row } from '../plugins/fix-your-prompt-files/src/node';
import { drawnKeys, fileNames, letterPress, listKeyKept, noticeKeys, noticeOf, undoPress, type NoticeInput } from '../plugins/fix-your-prompt-files/src/notice';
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
      '▎ f:  Yes, fix CLAUDE.md',
      '▎            no report is written in another format, except where a command names its own file.',
      '▎ n:  No, fix size-report.md',
      '▎            Write the list to `report.txt` at the repository root, as plain text, never Markdown a',
      '▎            new Markdown file in `docs/reports/`.',
      '▎',
      '▎ q:  dismiss   l:  all 3 open    click, or ctrl+x and the letter',
    ]);
  });
  it('takes its colours from the theme alone, the bar saying the state', () => {
    for (const [rows, tone] of [[draw(150, 30), 'warning'], [draw(150, 30, { entry: written() }), 'success']] as const) {
      expect(new Set(rows.map((row) => (row[0] as { color: string }).color))).toEqual(new Set([tone]));
      expect(spans(rows).filter((span) => span.color !== undefined && !['warning', 'success', 'error'].includes(span.color))).toEqual([]);
    }
  });
  it('draws a handed entry of the list in the suggestion colour', () => {
    const rows = listParts({ entries: [entry({ state: 'handed' })], open: null, checks, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(rows.flatMap((row) => spans([row])).filter((span) => span.text === '▎ ').map((span) => span.color)).toEqual(['suggestion']);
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
    expect(['blank', 'why', 'order', 'change'].filter((part) => ({ blank: lines(drawn).includes('▎'), why: text.includes('because:'), order: text.includes('Markdown file in `docs/reports/`; no report is written in another\n'), change: presses(drawn).includes('f:write/ignored') })[part])).toEqual(kept);
  });
  it.each<[string, Row[], string[]]>([
    ['room for all', draw(150, 30), ['f:write/ignored', 'n:write/followed', 'q:dismiss', 'l:list']],
    ['no room for the changes', draw(150, 9), ['f:turn/ignored', 'n:turn/followed', 'q:dismiss', 'l:list']],
    ['the orders cut to a row each', draw(80, 7), ['q:dismiss', 'f:turn/ignored', 'n:turn/followed', 'l:open']],
    ['the shortest', draw(150, 6), ['q:dismiss', 'f:turn/ignored', 'n:turn/followed', 'l:open']],
    ['turned to one side', draw(75, 7, { turned: 'ignored' }), ['f:write/ignored', 'n:turn/followed', 'q:back']],
    ['turned to the other side', draw(75, 7, { turned: 'followed' }), ['n:write/followed', 'f:turn/ignored', 'q:back']],
    ['turned, longer than the room', draw(75, 7, { turned: 'ignored', entry: long() }), ['l:open', 'n:turn/followed', 'q:back']],
    ['fixed', draw(105, 15, { entry: written() }), ['q:dismiss', 'u:undo', 'l:list']],
    ['moved since its fix', draw(105, 40, { entry: { ...written(), moved: true } }), ['q:dismiss', 'l:list']],
  ])('%s', (_name, rows, expected) => { expect(presses(rows)).toEqual(expected); });
  it('says See the fix where the change is not drawn', () => {
    expect(lines(draw(150, 9))).toEqual(expect.arrayContaining(['▎ f:  See the fix…   CLAUDE.md', '▎ n:  See the fix…   size-report.md']));
  });
  const refused: PromptCheck = { isReady: false, why: 'no file found for “x”' };
  it.each<[string, Row[], string, string]>([
    ['the ignored side', draw(150, 30, { checks: { ...checks, 'e1/ignored': refused } }), 'f:hand/ignored', '▎ f:  Yes, have Claude fix it'],
    ['the followed side', draw(150, 30, { checks: { ...checks, 'e1/followed': refused } }), 'n:hand/followed', '▎ n:  No, have Claude fix it'],
    ['the turned side', draw(75, 9, { turned: 'ignored', checks: { ...checks, 'e1/ignored': refused } }), 'f:hand/ignored', '▎ f:  Yes, have Claude fix it   n:  or fix size-report.md   q:  back'],
  ])('says why it cannot be written, and gives it to Claude: %s', (_name, rows, press, label) => {
    expect(presses(rows)).toContain(press);
    expect(lines(rows)).toContain(label);
    expect(spoken(rows)).toContain('cannot be written here: no file found for “x”');
  });
  it('hands a side with no file to Claude before it is looked at', () => {
    const one = entry();
    delete one.sides.ignored!.path;
    expect(presses(draw(150, 30, { entry: one, checks: {} }))).toEqual(['f:hand/ignored', 'n:write/followed', 'q:dismiss', 'l:list']);
  });
  it('keeps the write button on a side not looked at yet', () => { expect(presses(draw(150, 30, { checks: {} }))).toEqual(['f:write/ignored', 'n:write/followed', 'q:dismiss', 'l:list']); });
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
      '▎ q:  done   u:  undo   l:  all 2 open    click, or ctrl+x and the letter',
    ]);
    expect(lines(draw(150, 30, { entry: written(), waiting: 2 })).at(-1)).toContain('q:  next conflict ');
  });
  it('keeps the plugin-copy warning and undo where the change is cut', () => {
    const rows = draw(50, 6, { entry: written('/h/.claude/plugins/cache/x/y.md', ORDER.repeat(6)) });
    expect(spoken(rows)).toContain('A plugin’s installed copy: its next update writes over this.');
    expect(spoken(rows)).toContain('… more in the list');
    expect(presses(rows)).toEqual(['q:dismiss', 'u:undo', 'l:list']);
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
    ['met again', quietRows(entry(), quietText(entry(), false, pathOf), 150, true), ['▎ Prompts disagree again  size-report.md won over CLAUDE.md  q:  clear']],
    ['the other way', quietRows(entry(), quietText(entry(), true, pathOf), 150, false), ['▎ Prompts disagree again  the other way: size-report.md won over CLAUDE.md   clear']],
    ['a wording an earlier version filed', quietRows(wording(), quietText(wording(), false, pathOf), 70, true), ['▎ Suggested change  gitter.md · before any commit on…  q:  clear']],
    ['in a narrow window', quietRows(entry(), quietText(entry(), false, pathOf), 45, true), ['▎ Prompts disagree again', '▎ size-report.md won over', '▎ CLAUDE.md  q:  clear']],
  ])('the quiet line: %s', (_name, rows, expected) => { expect(lines(rows)).toEqual(expected); });
  const paths = (followed: string, ignored: string): PromptEntry => {
    const each = entry();
    each.sides.followed!.path = followed;
    each.sides.ignored!.path = ignored;
    return each;
  };
  const LINE = '▎ Two prompts disagree  size-report.md over CLAUDE.md · ';
  it.each<[string, PromptEntry, number, string]>([
    ['open', entry(), 100, `${LINE}not fixed yet`],
    ['dismissed', entry({ isSeen: true }), 100, `${LINE}not fixed yet`],
    ['fixed', written(), 100, `${LINE}fixed in CLAUDE.md:3`],
    ['handed over', entry({ state: 'handed' }), 100, `${LINE}handed to Claude`],
    ['gone', entry({ state: 'gone' }), 100, `${LINE}gone from the files`],
    ['names apart by case', paths('/w/claude.md', '/w/CLAUDE.md'), 100, '▎ Two prompts disagree  claude.md over CLAUDE.md · not fixed yet'],
    ['names apart by folder', paths('/w/pkg/CLAUDE.md', '/w/CLAUDE.md'), 100, '▎ Two prompts disagree  pkg/CLAUDE.md over CLAUDE.md · not fixed yet'],
    ['just fitting', entry(), 69, `${LINE}not fixed yet`],
    ['one cell short, the names give way', entry(), 68, '▎ Two prompts disagree  size-report.md over CLAUDE.… · not fixed yet'],
    ['the least of the names', entry(), 42, '▎ Two prompts disagree  s… · not fixed yet'],
    ['no room for a name', entry(), 41, '▎ Two prompts disagree  not fixed yet'],
    ['the least of the state', entry(), 26, '▎ Two prompts disagree  n…'],
    ['the title alone', entry(), 25, '▎ Two prompts disagree'],
    ['narrower than the title', entry(), 15, '▎ Two prompts…'],
  ])('the transcript keeps one line for a conflict: %s', (_name, each, columns, expected) => {
    const rows = cardRows(each, columns, pathOf, true);
    expect(lines(rows)).toEqual([expected]);
    expect(rowWidth(rows[0]!)).toBeLessThanOrEqual(columns);
    expect(rows.flatMap((row) => row.filter(isPress).map((part) => part.press))).toEqual([{ does: 'open', id: each.id }]);
  });
  it('a wording an earlier version filed keeps its whole card beside a notice', () => {
    expect(lines(cardRows(wording(), 70, pathOf, true))).toEqual(lines(cardRows(wording(), 70, pathOf, false)));
    expect(lines(cardRows(wording(), 70, pathOf, true))[2]).toBe('▎ before any commit on develop the brief states the branch and why');
  });
  it('with no screen for a notice the card draws the same bar and labels', () => {
    expect(lines(cardRows(entry(), 70, pathOf, false))).toEqual([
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
    const rows = listParts({ entries: [{ ...one, agent: 'Explore' }], open: 'e1', checks, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(lines(rows)[3]).toContain('· fixed in tidy/SKILL.md:3');
    expect(lines(rows)).toContain('▎ met by the Explore agent');
  });
  it.each([
    ['with the keys', true, true, 'tab and enter open an entry, its letters press, esc closes'],
    ['under a notice', false, true, 'click an entry, or ctrl+x l with an empty prompt, then tab and enter'],
    ['alone', false, false, 'click an entry, or ctrl+x tab, then tab and enter'],
    ['with an entry open and no notice', false, false, 'click, or ctrl+x tab, then the letter', 'e1'],
    ['with an entry open', false, true, 'click, or ctrl+x l with an empty prompt, then the letter', 'e1'],
  ])('the list says how it is pressed: %s', (_name, isFocused, hasNotice, hint, open = undefined) => {
    const rows = listParts({ entries: [entry({ state: 'handed' })], open: open ?? null, checks, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused, hasNotice }).map((part) => part.row);
    expect(lines(rows)[1]).toBe(hint);
    expect(lines(rows)[3]).toContain('size-report.md × CLAUDE.md · handed to Claude');
  });
  it('offers Claude for a wording the plugin cannot write', () => {
    const rows = listParts({ entries: [wording()], open: 'e1', checks: { 'e1/wording': { isReady: false, why: 'no file found for “x”' } }, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(presses(rows)).toContain('f:hand/wording');
    expect(lines(rows)).toContain('▎ f:  Have Claude fix it');
  });
  it.each([
    ['in plain words', '', '', ['▎ f:  Have Claude fix it', '▎ cannot be written here: in plain words']],
    ['with exact words', 'the brief', 'the whole brief', ['▎ f:  Have Claude fix it', '▎ the whole brief', '▎ cannot be written here: in plain words']],
  ])('an opened suggestion says the change, what it saves and what happened: %s', (_name, old, next, end) => {
    const one = wording();
    one.sides.wording = { ...one.sides.wording!, change: { old, new: next }, idea: { goal: 'The release is out.', friction: 'Two builds failed.', change: 'Name the branch rule once.', saves: 'two builds' } };
    const rows = listParts({ entries: [one], open: 'e1', checks: { 'e1/wording': { isReady: false, why: 'in plain words' } }, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(lines(rows).slice(4, -1)).toEqual(['▎ Suggested change  gitter.md', '▎ Name the branch rule once.', '▎ It would have saved: two builds', '▎ Met in: The release is out.', '▎ What happened: Two builds failed.', ...end]);
    // A press waits until the plain words were on screen too.
    expect(rows.flatMap((row) => row.filter(isPress)).find((part) => part.press.does === 'hand')).toMatchObject({ above: 4, below: end.length - 1 });
    expect(listText([one], pathOf, 0, 0).split('\n')).toEqual(['Suggested change · met 1 time, just now', '  gitter.md: Name the branch rule once.', '    It would have saved: two builds', ...(old === '' ? [] : ['    - the brief', '    + the whole brief'])]);
  });
  it('an opened entry of the list is the notice without its footer', () => {
    const rows = listParts({ entries: [entry()], open: 'e1', checks, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(lines(rows).slice(4, -1)).toEqual(lines(draw(120, 40)).slice(0, -2));
    const opened = listParts({ entries: [wording()], open: 'e1', checks: { 'e1/wording': { isReady: true, line: 2, real: 'z' } }, said: {}, columns: 120, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false }).map((part) => part.row);
    expect(lines(opened).slice(4, -1)).toEqual(['▎ Suggested change  gitter.md:2', '▎ before any commit on develop the brief states the branch and why', '▎ f:  Fix gitter.md', '▎ the whole brief']);
  });
});

it.each([
  ['ignored', 'a change that fits', entry(), { f: 'write', n: 'turn', q: 'back' }],
  ['ignored', 'a change longer than the room, whose own letter opens the list', long(), { f: 'open', l: 'open', n: 'turn', q: 'back' }],
  ['followed', 'a change longer than the room, whose own letter opens the list', long(), { f: 'turn', l: 'open', n: 'open', q: 'back' }],
] as const)('a notice turned to the %s side, %s', (side, _name, one, expected) => {
  const keys = noticeKeys(draw(75, 7, { turned: side, entry: one }), side);
  expect(Object.fromEntries([...keys].map(([letter, press]) => [letter, press.does]).sort())).toEqual(expected);
});

describe('a list button that writes waits for its whole change to have been shown', () => {
  const parts = listParts({ entries: [entry()], open: 'e1', checks, said: {}, columns: 98, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false });
  const find = (list: typeof parts, does: string) => list.flatMap((part, y) => part.row.filter(isPress).filter((press) => press.press.does === does && 'side' in press.press && press.press.side === 'ignored').map((press) => ({ y, press })))[0]!;
  const { y, press } = find(parts, 'write'), below = press.spans.length > 0 ? press.below! : 0;
  const unseen = (seen: Map<string, Set<number>>, offset: number, bodyRows: number) => find(seenParts(parts, seen, { offset, bodyRows }, 98), 'write').press.unseen;
  it('has a change under it', () => { expect(below).toBeGreaterThan(0); });
  it.each([
    ['all of it in the window', 0, parts.length, false],
    ['the last row of the change at the foot', y, below + 1, false],
    ['the last row one below the foot', y, below, true],
    ['the button one above the head', y + 1, below + 1, true],
  ])('%s', (_name, offset, bodyRows, isHeld) => { expect(unseen(new Map(), offset, bodyRows) !== undefined).toBe(isHeld); });
  it('holds undo until the change above its button has been shown', () => {
    const fixed = listParts({ entries: [written()], open: 'e1', checks, said: {}, columns: 98, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false });
    const at = fixed.findIndex((part) => part.row.filter(isPress).some((each) => each.press.does === 'undo'));
    const head = at - fixed[at]!.row.filter(isPress)[0]!.above!, seen = new Map<string, Set<number>>();
    const undo = (offset: number, bodyRows: number) => seenParts(fixed, seen, { offset, bodyRows }, 98)[at]!.row.filter(isPress)[0]!.unseen;
    expect(head).toBeLessThan(at);
    expect(undo(at, 1)).toBe(head);
    expect(undo(head, at - head)).toBeUndefined();
  });
  it.each([['followed', 'write', checks], ['ignored', 'hand', { 'e1/ignored': { isReady: false, why: 'no' } }]] as const)('holds the %s %s button too', (name, does, over) => {
    const list = listParts({ entries: [entry()], open: 'e1', checks: { ...checks, ...over }, said: {}, columns: 98, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false });
    const at = list.findIndex((part) => part.row.filter(isPress).some((each) => each.press.does === does && 'side' in each.press && each.press.side === name));
    expect(seenParts(list, new Map(), { offset: at, bodyRows: 1 }, 98)[at]!.row.filter(isPress)[0]!.unseen).toBe(at + 1);
  });
  it.each([
    ['one row past the end', parts.length - 10 + 1, 10],
    ['far past the end of a list that got shorter', 299, parts.length],
  ])('a window told to stand %s stands at the end', (_name, offset, bodyRows) => {
    const seen = new Map<string, Set<number>>(), end = new Map<string, Set<number>>();
    seenParts(parts, seen, { offset, bodyRows }, 98);
    seenParts(parts, end, { offset: parts.length - bodyRows, bodyRows }, 98);
    expect([...seen.values()].some((rows) => rows.size > 0)).toBe(true);
    expect(seen).toEqual(end);
  });
  it('counts nothing while the window may still move, and scrolls no further than the end', () => {
    const seen = new Map<string, Set<number>>(), held = (window: { offset: number; bodyRows: number; isMoving?: boolean }) => find(seenParts(parts, seen, window, 98), 'write').press.unseen;
    expect(held({ offset: 0, bodyRows: parts.length, isMoving: true })).toBe(0);
    // Nor does the row say why it waits: the window it would speak of is not known yet.
    expect(textOf(seenParts(parts, new Map(), { offset: 0, bodyRows: parts.length, isMoving: true }, 98)[y]!.row)).not.toContain('shows it all first');
    expect(held({ offset: 0, bodyRows: parts.length - y + 1, isMoving: true })).toBe(y - 1);
    expect(held({ offset: 0, bodyRows: parts.length })).toBeUndefined();
  });
  it('lets the undo of a change written in this chat act at once, and no other undo', () => {
    const fixed = listParts({ entries: [written()], open: 'e1', checks, said: {}, columns: 98, now: 0, pathOf, unread: 0, isFocused: true, hasNotice: false });
    const held = (one: PromptEntry) => seenParts(fixed, new Map(), { offset: 0, bodyRows: 1 }, 98, new Set([JSON.stringify(undoPress(one))])).flatMap((part) => part.row.filter(isPress)).find((each) => each.press.does === 'undo')!.unseen !== undefined;
    expect([held(written()), held(written('/w/CLAUDE.md', 'other words'))]).toEqual([false, true]);
  });
  it('says why it waits where the row has room, and counts afresh at another width', () => {
    const seen = new Map<string, Set<number>>(), row = (columns: number) => textOf(seenParts(parts, seen, { offset: y, bodyRows: 1 }, columns)[y]!.row);
    expect(row(98)).toContain('  shows it all first');
    expect(row(20)).not.toContain('shows it all first');
    for (let at = y + 1; at <= y + below; at += 1) seenParts(parts, seen, { offset: at, bodyRows: 1 }, 98);
    expect(find(seenParts(parts, seen, { offset: y, bodyRows: 1 }, 98), 'write').press.unseen).toBeUndefined();
    expect(find(seenParts(parts, seen, { offset: y, bodyRows: 1 }, 99), 'write').press.unseen).toBe(y + 1);
  });
  it('counts what earlier windows showed, and names the first row not yet shown', () => {
    const seen = new Map<string, Set<number>>();
    expect(unseen(seen, y, 1)).toBe(y + 1);
    for (let row = y + 1; row < y + below; row += 1) expect(unseen(seen, row, 1)).toBe(row + 1);
    expect(unseen(seen, y + below, 1)).toBeUndefined();
  });
});

it.each([
  ['a drawn button', 'f', 'Prompt', false, { does: 'dismiss', id: 'e1' }],
  ["a drawn button, from another plugin's row", 'f', 'AbovePrompt', false, { does: 'dismiss', id: 'e1' }],
  ['nothing in a pane, which presses its own', 'f', 'Pane', true, undefined],
  ['nothing for a letter not drawn', 'n', 'Prompt', true, undefined],
  ['the list where the chat has its key', 'l', 'Prompt', true, { does: 'list' }],
  ['nothing for the list without it', 'l', 'Prompt', false, undefined],
])('ctrl+x and a letter presses %s', (_name, letter, component, hasListKey, press) => {
  expect(letterPress(letter, component, new Map([['f', { does: 'dismiss', id: 'e1' }]]), hasListKey)).toEqual(press);
});

it.each([
  ['a conflict filed with a screen', [{ id: 'e1', hasScreen: true }], entry(), true],
  ['one filed with no screen', [{ id: 'e1', hasScreen: false }], entry(), false],
  ['a suggested change', [{ id: 'e1', hasScreen: true }], entry({ kind: 'wording' }), false],
  ['a call whose entry is gone', [{ id: 'e2', hasScreen: true }], entry(), false],
  ['no call', [], entry(), false],
])('a reload keeps the list key for %s', (_name, calls, one, kept) => { expect(listKeyKept(calls, [one])).toBe(kept); });

it('a drawing that ends after a newer one did sets no keys', () => {
  const keys = drawnKeys(), first = keys.begin(), second = keys.begin(), press = { does: 'dismiss', id: 'e1' } as const;
  second(new Map([['n', press]]));
  first(new Map([['f', press]]));
  expect([...keys.now()]).toEqual([['n', press]]);
  // One that ends first still counts until the newer one is done.
  const third = keys.begin(), fourth = keys.begin();
  third(new Map([['f', press]]));
  expect([...keys.now()]).toEqual([['f', press]]);
  fourth(new Map());
  expect([...keys.now()]).toEqual([]);
});

it('a drawn l button wins over opening the list', () => {
  expect(letterPress('l', 'Prompt', new Map([['l', { does: 'open', id: 'e1' }]]), true)).toEqual({ does: 'open', id: 'e1' });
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
