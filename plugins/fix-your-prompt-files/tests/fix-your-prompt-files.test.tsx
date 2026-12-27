import type { On } from 'claude-code';
import { describe, expect, mock, type Engine, type MockClock } from 'claude-code/testing';
import { test } from './untimed';

// Run with `claude plugin test plugins/fix-your-prompt-files`: `on` here sits beneath the plugin and stands for the engine.

const FLAG = 'mcp__fix-your-prompt-files__flag', REFLECT = 'mcp__fix-your-prompt-files__reflect';
const LIST = '/home-test/.local/state/fix-your-prompt-files/list';
const RULE = '/w/rules/reports.md', COMMAND = '/w/.claude/commands/size-report.md', REAL = '/store/reports.md';
const RULE_TEXT = '# Notes\n\nEvery report is a Markdown file.\n', COMMAND_TEXT = 'Write the list as plain text.\n';
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const;

const CALL = {
  followed_source: '/size-report', followed_order: 'Write the list as plain text.', dropped_source: RULE, dropped_order: 'Every report is a Markdown file.', why: 'You typed it.',
  fix_dropped: { old: 'a Markdown file.', new: 'a Markdown file, unless a command says otherwise.' }, fix_followed: { old: 'as plain text', new: 'as Markdown' },
};
const FIXED = RULE_TEXT.replace('a Markdown file.', 'a Markdown file, unless a command says otherwise.');
const SCREEN = { text: "On the user's screen. Go on with the work, and name it in your final reply after the answer, in one line that quotes neither order, since the plugin shows the user both: **Prompt conflict:** the two file names, and the one you followed." };
const LISTED = "On the user's list. Go on with the work, and name it in your final reply after the answer, in one line: **Prompt conflict:** the two prompts, what each orders, the one you followed.";

let clock: MockClock;
/** Files in memory, `RULE` a symbolic link to `REAL`; `surfaces` empty is a run with no screen. */
function world(on: On, how: { surfaces?: readonly string[]; env?: Record<string, string>; failing?: string } = {}) {
  mock.env(on, { HOME: '/home-test', ...how.env });
  clock = mock.clock(on, { now: 1_800_000_000_000 });
  const files = new Map<string, string>([[REAL, RULE_TEXT], [COMMAND, COMMAND_TEXT]]), versions = new Map<string, number>(), mtimes = new Map<string, number>(), links = new Map([[RULE, REAL]]);
  const real = (path: string) => links.get(path) ?? path, missing = (path: string) => ({ deny: `${path} failed: ENOENT` }) as never;
  // What a test breaks: a write of `path` fails outright or half done; another chat acts just before one lands.
  const fault: { hangs?: boolean; write?: (path: string, data: string) => 'torn' | 'deny' | undefined; before?: (path: string, data: string) => void; call?: Record<string, unknown>; hidden?: string; drop?: string; unreadable?: string; once?: boolean; code?: string; garbled?: string; hold?: (key: string) => Promise<void> | undefined; state?: Record<string, unknown> } = {};
  // 0 is a file that is not there, as `ifVersion` reads it.
  const version = (path: string) => (files.has(path) ? versions.get(path) ?? 1 : 0), tools: string[] = [], notes: string[] = [], opened: unknown[] = [], order: string[] = [], prompts: unknown[] = [], sent: { text: string }[] = [], writes: string[] = [], screen: string[] = [], runs: string[] = [], redraws: string[] = [], titles: unknown[] = [];
  let failures = how.failing === undefined ? 0 : 1;
  on('state.get', async (_$, e, next) => {
    const { key } = e as unknown as { key: string };
    await fault.hold?.(key);
    return fault.state?.[key] === undefined ? next(e) : ({ value: { value: fault.state[key], version: 1 } } as never);
  });
  on('fs.read', async (_$, e) => { if (e.path === fault.unreadable) { if (fault.once === true) fault.unreadable = undefined; return { deny: `${e.path} failed: ${fault.code ?? 'EACCES'}` } as never; } if (e.path === fault.garbled) return { value: { base64: '//4A' } } as never; const text = files.get(real(e.path)); if (text === undefined) return missing(e.path); return { value: (e as { as?: string }).as === 'bytes' ? { base64: (new TextEncoder().encode(text) as Uint8Array & { toBase64: () => string }).toBase64() } : text } as never; });
  on('fs.stat', async (_$, e) => { const path = real(e.path); if (!files.has(path)) return missing(e.path); return { value: { kind: 'file', size: files.get(path)!.length, mtimeMs: mtimes.get(path) ?? 0, isLink: path !== e.path, version: version(path), ...((e as { resolve?: boolean }).resolve === true ? { realPath: path } : {}) } } as never; });
  on('fs.list', async (_$, e) => { order.push('read'); const inside = [...files.keys()].filter((path) => path.startsWith(`${e.path}/`)); if (inside.length === 0) return missing(e.path); return { value: inside.map((path) => ({ name: path.slice(e.path.length + 1), kind: 'file', size: 1, mtimeMs: 0, isLink: false })) } as never; });
  on('fs.write', async (_$, e) => {
    const { path, text, base64, ifVersion } = e as unknown as { path: string; text?: string; base64?: string; ifVersion?: number }, bytes = base64 ?? (e as unknown as { data?: { base64?: string } }).data?.base64;
    if (links.has(path)) return { deny: 'a conditional write follows no link' } as never;
    const data = bytes === undefined ? text ?? '' : new TextDecoder().decode((Uint8Array as unknown as { fromBase64: (b: string) => Uint8Array }).fromBase64(bytes));
    fault.before?.(path, data);
    if (ifVersion !== undefined && ifVersion !== version(path)) return { value: { isSet: false, version: version(path) } } as never;
    const broken = fault.write?.(path, data);
    if (broken === 'deny') return { deny: `${path} failed: EACCES` } as never;
    put(path, broken === 'torn' ? data.slice(0, data.length >> 1) : data);
    if (broken === 'torn') return { deny: `${path} failed: ENOSPC` } as never;
    if (!path.startsWith(LIST)) writes.push(path);
    return { value: ifVersion === undefined ? undefined : { isSet: true, version: version(path) } } as never;
  });
  on('fs.remove', async (_$, e) => {
    const { ifVersion } = e as unknown as { ifVersion?: number };
    if (ifVersion !== undefined && ifVersion !== version(e.path)) return { value: { isDeleted: false, version: version(e.path) } } as never;
    files.delete(e.path);
    return { value: ifVersion === undefined ? undefined : { isDeleted: true, version: 0 } } as never;
  });
  on('process.run', async (_$, e) => (runs.push(...((e as { argv?: string[] }).argv ?? [])), { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never);
  on('session.id', async () => ({ value: 'sess-1' }) as never);
  on('session.surfaces', async () => ({ value: how.surfaces ?? ['terminal'] }) as never);
  on('session.start', async (_$, e) => ({ cwd: e.cwd }));
  on('session.end', async (_$, e) => ({ sessionId: e.sessionId }));
  on('turn.start', async (_$, e) => ({ turnId: e.turnId }));
  on('agent.list', async () => ({ value: [{ id: 'agent-1', type: 'Explore', description: 'x', status: 'running' }] }) as never);
  on('tool.register', async (_$, e) => { if (e.name === how.failing && failures > 0) { failures -= 1; return { deny: 'not now' } as never; } tools.push(e.name); return { value: { tool: `mcp__fix-your-prompt-files__${e.name}` } } as never; });
  on('tool.call', async () => (fault.call ?? { result: 'output' }) as never);
  // Offered to every loop but `fault.hidden`'s ('' for the main chat); a single call's answer here is always a refusal.
  on('tool.offer', async (_$, e) => ({ isOffered: e.for === 'list' && (e.agentId ?? '') !== fault.hidden }));
  on('command.register', async (_$, e) => ({ value: { command: e.name } }) as never);
  on('prompt.submit', async (_$, e) => { prompts.push(e.context); if (e.origin.kind === 'plugin') { sent.push({ text: e.text }); if (fault.drop !== undefined) return { drop: fault.drop }; if (fault.hangs === true) await new Promise(() => undefined); } return { text: e.text }; });
  on('prompt.context', async (_$, e) => ({ blocks: e.blocks }));
  on('ui.notify', async (_$, e) => { notes.push(e.text); titles.push((e as { title?: string }).title); return { value: { isSent: true, channel: 'x' } } as never; });
  on('ui.open', async (_$, e) => { opened.push(e.id); order.push('open'); return { value: { isPlaced: true } } as never; });
  on('ui.log', async (_$, e) => { screen.push(JSON.stringify(e)); return { value: undefined } as never; });
  on('ui.focus', { plugin: '*' }, async () => ({}));
  on('ui.invalidate', async (_$, e, next) => { redraws.push(e.event); return next(e); });
  on('ui.render', async ($, e) => { const { Box } = $.ui.resolve(e); return <Box />; });
  /** A write from outside the plugin's own call: another chat's, or a person's. */
  const put = (path: string, data: string) => { const next = version(path) + 1; files.set(path, data); versions.set(path, next); };
  const entries = () => [...files].filter(([path]) => path.startsWith(LIST) && path.endsWith('.json')).map(([, text]) => JSON.parse(text) as Listed);
  const change = (over: (entry: Listed) => Partial<Listed>) => { const [one] = entries(); put(`${LIST}/${one!.id}.json`, JSON.stringify({ ...one, ...over(one!) })); };
  return { mtimes, redraws, order, runs, files, tools, notes, opened, prompts, sent, writes, screen, titles, entries, fault, put, change };
}

type Listed = { id: string; state: string; times: number; last: number; isSeen: boolean; agent?: string; moved?: boolean; pending?: unknown; written?: Record<string, unknown>; sides: Record<string, { path?: string; order: string; idea?: Record<string, string>; change: { old: string; new: string } }> };
const CHANGE = { old: 'a Markdown file.', new: 'a Markdown file, unless a command says otherwise.' };
const AT = RULE_TEXT.indexOf(CHANGE.old);
/** The record a press leaves while it writes. */
const WRITTEN = { side: 'ignored', real: REAL, ...CHANGE, before: RULE_TEXT.slice(0, AT), after: '\n', at: AT, line: 3, when: 1 };

const start = ($: Engine) => $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true });
let calls = 0;
const flag = ($: Engine, over: Record<string, unknown> = {}) => $.tool.run({ tool: FLAG, tool_use_id: `call-${calls += 1}`, ...CALL, ...over } as never) as Promise<{ text?: string }>;
const site = (component: 'AbovePrompt' | 'Pane', surface: string) => ({
  plugin: 'fix-your-prompt-files', component, requestId: component === 'Pane' ? 'prompt-files' : 'band', surface,
  props: component === 'Pane' ? { title: 'Prompt files', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } : { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 195, scroll: { offset: 0, bodyRows: 20 }, view: {} },
});

type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] };
/** A drawing as its texts and its buttons' keys. */
function seen(tree: unknown): { text: string; buttons: string[]; keys: string[]; kinds: Set<string> } {
  const out = { text: '', buttons: [] as string[], keys: [] as string[], kinds: new Set<string>() };
  const walk = (node: unknown): void => {
    if (typeof node === 'string') { out.text += node; return; }
    if (typeof node !== 'object' || node === null) return;
    const el = node as Drawn;
    if (el.type !== undefined) out.kinds.add(el.type);
    if (el.type === 'Button' && el.props?.hotkey !== undefined) out.keys.push(String(el.props.hotkey));
    if (el.type === 'Button') out.buttons.push(String(el.props?.key).replace(/\/[a-z0-9]+-[a-z0-9]+/, ''));
    for (const child of el.children ?? []) walk(child);
  };
  walk(tree);
  return out;
}
/** A drawing once the engine's own move of its window is over. */
async function settled(ui: { drawn: () => Promise<unknown> }): Promise<unknown> {
  await ui.drawn();
  await clock.advance(150);
  return ui.drawn();
}
async function look($: Engine, component: 'AbovePrompt' | 'Pane' = 'AbovePrompt', surface = 'terminal') {
  const ui = await $.ui.mount(site(component, surface) as never), out = seen(await ui.drawn());
  await ui.unmount();
  return out;
}
async function press($: Engine, key: string, component: 'AbovePrompt' | 'Pane' = 'AbovePrompt'): Promise<void> {
  const ui = await $.ui.mount(site(component, 'terminal') as never);
  await settled(ui);
  await $.ui.press({ plugin: 'fix-your-prompt-files', key });
  await ui.unmount();
}
const NOTICE = ['write/ignored', 'write/followed', 'dismiss', 'list'];
/** The flag call's own row of the transcript. */
async function card($: Engine, call: string, surface = 'terminal') {
  const ui = await $.ui.mount({ plugin: 'fix-your-prompt-files', component: 'ToolUse', requestId: call, surface, viewport: { columns: 120, rows: 40 }, props: { tool: FLAG, tool_use_id: call, input: {}, isRunning: false, isErrored: false, isInterrupted: false } } as never), out = seen(await ui.drawn());
  await ui.unmount();
  return out;
}
const LINE = '▎ Two prompts disagree  size-report.md over reports.md · ';
const ORDERS = ['Write the list as plain text.', 'Every report is a Markdown file.'];

describe('a conflict', () => {
  test('is a notice with a fix for each side, on every surface, and names the files', async ($, on) => {
    const w = world(on);
    await start($);
    expect(w.tools).toEqual(['flag', 'reflect']);
    expect((await flag($, { tool_use_id: 'call-new' })).text).toBe(SCREEN.text);
    for (const surface of SURFACES) {
      const row = await card($, 'call-new', surface);
      expect([row.text, row.buttons]).toEqual([`${LINE}not fixed yet`, ['open']]);
      const band = await look($, 'AbovePrompt', surface);
      expect(band.buttons).toEqual(NOTICE);
      for (const part of ['.claude/commands/size-report.md:1', 'rules/reports.md:3', 'Write the list as plain text.', 'Every report is a Markdown file.', 'because: You typed it.', 'Yes, fix reports.md', 'No, fix size-report.md']) expect(band.text).toContain(part);
    }
    expect(w.notes).toEqual(['Two prompts order opposite things. Followed .claude/commands/size-report.md, ignored rules/reports.md.']);
    expect(w.titles).toEqual(['Two prompts disagree']);
    expect(w.entries().map((entry) => [entry.sides.followed!.path, entry.sides.ignored!.path])).toEqual([[COMMAND, RULE]]);
  });

  test('is one quiet line once dismissed, in the next chat too, until the next prompt', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    await press($, `dismiss/${w.entries()[0]!.id}`);
    expect((await look($)).buttons).toEqual([]);
    await start($);
    expect((await flag($)).text).toBe(SCREEN.text.replace("On the user's screen.", "On the user's list already, and named on their screen."));
    const quiet = await look($);
    expect(quiet.buttons).toEqual(['open', 'hush']);
    expect(quiet.text).toBe('▎ Prompts disagree again  size-report.md won over reports.md   clear ');
    expect(w.entries().map((entry) => entry.times)).toEqual([2]);
    await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } } as never);
    expect((await look($)).buttons).toEqual([]);
  });

  test('keeps its row whole where an earlier version filed the call', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    // As 0.1.1 filed it: the bare id. The host keeps the value over the reload that brings this version in.
    w.fault.state = { calls: { 'call-old': w.entries()[0]!.id } };
    const row = await card($, 'call-old');
    for (const order of ORDERS) expect(row.text).toContain(order);
  });

  test('closes when a quoted text is gone from its file', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    w.files.set(REAL, '# Notes\n');
    await start($);
    expect(w.entries().map((entry) => entry.state)).toEqual(['gone']);
    expect((await look($)).buttons).toEqual([]);
  });

  test('met by a sub-agent is drawn in the main chat, its agent named', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, { agentId: 'agent-1' });
    const band = await look($);
    expect(band.buttons).toEqual(NOTICE);
    expect(band.text).toContain('The Explore agent had to pick one.');
    expect(w.entries().map((entry) => entry.agent)).toEqual(['Explore']);
  });

  test('with a prompt no file holds says so and offers it to Claude instead', async ($, on) => {
    world(on);
    await start($);
    await flag($, { dropped_source: 'system prompt', dropped_order: 'An order of its own.', fix_dropped: { old: 'of its own', new: 'of ours' } });
    const band = await look($);
    expect(band.buttons).toEqual(['hand/ignored', 'write/followed', 'dismiss', 'list']);
    expect(band.text).toContain('Yes, have Claude fix it');
    expect(band.text).toContain('cannot be written here: no file found for “system prompt”');
  });
});

test('one order with no file is one entry however each report names it; another order, or a file that holds it, is another', async ($, on) => {
  const w = world(on), note = 'Do NOT Write report files.';
  w.files.set('/w/rules/notes.md', `${note}\n`);
  await start($);
  const report = (at: number, over: Record<string, unknown> = {}) => flag($, { followed_source: `brief ${at}`, followed_order: `Write report ${at} to a file.`, dropped_source: `system prompt, part ${at}`, dropped_order: note, fix_dropped: { old: note, new: 'Write the files a brief asks for.' }, ...over });
  for (let at = 1; at <= 11; at += 1) await report(at);
  await report(12, { dropped_order: 'Answer in one line.' });
  await report(13, { dropped_source: '/w/rules/notes.md' });
  expect(w.entries().map((entry) => [entry.sides.ignored!.order, entry.sides.ignored!.path ?? 'no file', entry.times]).sort()).toEqual([['Answer in one line.', 'no file', 1], [note, '/w/rules/notes.md', 1], [note, 'no file', 11]]);
});

describe('a press', () => {
  test('writes the change behind the link, and a second one takes it back byte for byte', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    const id = w.entries()[0]!.id;
    expect(w.writes).toEqual([]);
    await press($, `write/${id}/ignored`);
    expect([w.writes, w.files.get(REAL), w.entries()[0]!.state]).toEqual([[REAL], FIXED, 'fixed']);
    const fixed = await look($);
    expect(fixed.buttons).toEqual(['dismiss', 'undo', 'list']);
    expect(fixed.text).toContain('rules/reports.md:3');
    expect((await card($, `call-${calls}`)).text).toBe(`${LINE}fixed in reports.md:3`);
    await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } } as never);
    expect(w.prompts).toEqual([['The user changed a prompt you have loaded, /w/rules/reports.md: “a Markdown file.” now reads “a Markdown file, unless a command says otherwise.”. Follow the file as it now reads.']]);
    await press($, `undo/${id}`);
    expect([w.files.get(REAL), w.entries()[0]!.state]).toEqual([RULE_TEXT, 'open']);
    expect((await look($)).buttons).toEqual(NOTICE);
    expect((await card($, `call-${calls}`)).text).toBe(`${LINE}not fixed yet`);
  });

  test('writes nothing when the old words came to stand twice', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    w.files.set(REAL, RULE_TEXT + RULE_TEXT);
    await press($, `write/${w.entries()[0]!.id}/ignored`);
    expect([w.writes, w.files.get(REAL)]).toEqual([[], RULE_TEXT + RULE_TEXT]);
    expect((await look($)).text).toContain('Not written: the old words stand more than once in the file.');
  });

  test('undoes nothing when the words around the change moved on', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($);
    const id = w.entries()[0]!.id;
    await press($, `write/${id}/ignored`);
    w.files.set(REAL, '# Other\n');
    await press($, `undo/${id}`);
    expect(w.files.get(REAL)).toBe('# Other\n');
    expect((await look($)).text).toContain('Not undone: the file changed around the written words since.');
  });
});

const IDEAS = [
  { prompt: '/size-report', change: 'Say in what order the list goes.', saves: 'one guess and one rewrite', old: 'the list', new: 'the sorted list' },
  { prompt: RULE, change: 'Name the folder reports go to.', saves: 'two searches' },
];
let reflections = 0;
/** One reflect call; its row of the transcript is `reflect-{n}`. */
const reflect = ($: Engine, suggestions: readonly Record<string, unknown>[] = IDEAS, over: Record<string, unknown> = {}) => $.tool.run({ tool: REFLECT, tool_use_id: `reflect-${reflections += 1}`, goal: 'The size report.', friction: 'The order was a guess, the folder a search.', suggestions, ...over } as never) as Promise<{ text?: string; deny?: string }>;
const KEPT = "Kept on the user's list. In your final reply, after the answer and before any closing line your other prompts ask for, put **Prompt suggestions:** and one plain line for each: the prompt's file, the change, what it would have saved.";

describe('a reflection', () => {
  test('is one quiet line and one entry a suggestion, the costliest first, never the notice', async ($, on) => {
    const w = world(on);
    await start($);
    expect((await reflect($)).text).toBe(KEPT);
    const quiet = await look($);
    expect(quiet.buttons).toEqual(['open', 'hush']);
    expect(quiet.text).toBe('▎ Suggested change  1 of 2: size-report.md · Say in what order the list goes.   clear ');
    expect(w.notes).toEqual([]);
    const ui = await $.ui.mount({ plugin: 'fix-your-prompt-files', component: 'ToolUse', requestId: 'r', surface: 'terminal', viewport: { columns: 120, rows: 40 }, props: { tool: REFLECT, tool_use_id: `reflect-${reflections}`, input: {}, isRunning: false, isErrored: false, isInterrupted: false } } as never);
    expect(seen(await ui.drawn()).text).toBe('▎ Suggested changes▎ size-report.md · Say in what order the list goes.▎ reports.md · Name the folder reports go to.');
    await ui.unmount();
    const id = w.entries().find((entry) => entry.sides.wording!.path === COMMAND)!.id;
    await press($, `open/${id}`);
    expect(w.opened).toEqual(['prompt-files']);
    for (const surface of SURFACES) {
      const pane = await look($, 'Pane', surface);
      expect(pane.buttons).toEqual(['fold', 'write/wording', 'fold']);
      expect(pane.text.indexOf('size-report.md')).toBeLessThan(pane.text.indexOf('reports.md '));
    }
    expect(w.writes).toEqual([]);
    await press($, `write/${id}/wording`, 'Pane');
    expect([w.writes, w.files.get(COMMAND)]).toEqual([[COMMAND], 'Write the sorted list as plain text.\n']);
    await press($, `undo/${id}`, 'Pane');
    expect(w.files.get(COMMAND)).toBe(COMMAND_TEXT);
  });

  test('with no exact words is handed to Claude by a press, and writes nothing', async ($, on) => {
    const w = world(on);
    await start($);
    await reflect($, [IDEAS[1]!]);
    const { id } = w.entries()[0]!;
    await press($, `open/${id}`);
    expect((await look($, 'Pane')).buttons).toEqual(['fold', 'hand/wording']);
    expect(w.sent).toEqual([]);
    await press($, `hand/${id}/wording`, 'Pane');
    await clock.advance(1);
    expect([w.writes, w.entries()[0]!.state]).toEqual([[], 'handed']);
    expect(w.sent.map(({ text }) => text)).toEqual([[
      'The user pressed “Have Claude fix it” in the fix-your-prompt-files plugin: a prompt needs a change, and the plugin cannot write it itself (the suggestion is in plain words, with no exact ones).',
      [`The prompt to change: ${RULE}`, 'The change: Name the folder reports go to.', 'It would have saved: two searches', 'The work it was met in: The size report.', 'What went wrong there: The order was a guess, the folder a search.'].join('\n'),
      "Make this change in that file, or in the durable file it was built from, by the project's own rules for prompt files. If no file holds it, or the file says so already, change nothing and say so in one line.",
    ].join('\n\n')]);
  });

  // As the versions up to 0.1.1 filed a better wording: its cost for an order, and no idea.
  for (const [name, source, buttons, state, text] of [
    ['is written by a press', { source: '/size-report', path: COMMAND }, 'write/wording', 'fixed', 'Write the sorted list as plain text.\n'],
    ['with no file is handed over by a press', { source: 'system prompt' }, 'hand/wording', 'handed', COMMAND_TEXT],
  ] as const) {
    test(`an earlier version filed, on the list all along, ${name}`, async ($, on) => {
      const w = world(on);
      w.put(`${LIST}/old-1.json`, JSON.stringify({ version: 1, id: 'old-1', kind: 'wording', why: '', sides: { wording: { ...source, order: 'It named no order.', isQuoted: false, isOldFound: true, change: { old: 'the list', new: 'the sorted list' } } }, first: 1, last: 1, times: 1, isSeen: false, state: 'open' }));
      await start($);
      await press($, 'fold/old-1', 'Pane');
      const pane = await look($, 'Pane');
      expect(pane.buttons).toEqual(['fold', buttons]);
      expect(pane.text).toContain('It named no order.');
      await press($, buttons.replace('/', '/old-1/'), 'Pane');
      await clock.advance(1);
      expect([w.entries()[0]!.state, w.files.get(COMMAND)]).toEqual([state, text]);
      expect(w.sent.map((one) => one.text.includes('What its words cost: It named no order.'))).toEqual(state === 'handed' ? [true] : []);
    });
  }

  const scratch = '/tmp/work/brief.md', AGAIN = 'If a durable prompt produced it or should have covered this, call once more for that prompt alone; else drop the suggestion and leave it out of your reply.';
  for (const [name, suggestions, env, text, count] of [
    ['a throwaway file beside a durable one', [{ ...IDEAS[1], prompt: scratch }, IDEAS[0]], {}, `${KEPT}\n\nNot kept, since a throwaway file is never loaded again: ${scratch}. ${AGAIN}`, 1],
    ['a throwaway file alone', [{ ...IDEAS[1], prompt: scratch }], {}, `Not kept, since a throwaway file is never loaded again: ${scratch}. ${AGAIN}`, 0],
    ["a file in the machine's own temporary folder", [{ ...IDEAS[1], prompt: '/scratch/b.md' }], { TMPDIR: '/scratch/' }, `Not kept, since a throwaway file is never loaded again: /scratch/b.md. ${AGAIN}`, 0],
  ] as const) {
    test(`keeps no suggestion about ${name}`, async ($, on) => {
      const w = world(on, { env });
      await start($);
      expect((await reflect($, suggestions as never)).text).toBe(text);
      expect(w.entries().length).toBe(count);
    });
  }

  for (const [name, suggestions, over] of [
    ['no suggestion', [], {}], ['suggestions that are no list', 'x', {}], ['a suggestion that names no prompt', [{ ...IDEAS[0], prompt: ' ' }], {}],
    ['one that says no change', [{ ...IDEAS[0], change: undefined }], {}], ['no friction', IDEAS, { friction: '' }], ['an empty one among good ones', [IDEAS[0], null], {}],
  ] as const) {
    test(`with ${name} is refused whole`, async ($, on) => {
      const w = world(on);
      await start($);
      expect(await reflect($, suggestions as never, over)).toEqual({ deny: 'A reflection needs the goal, the friction, and for each suggestion its prompt, the change and what it would have saved.' });
      expect(w.entries()).toEqual([]);
    });
  }

  test('of a sub-agent reaches the main chat once, three suggestions at most, and stays out of its own reply', async ($, on) => {
    const w = world(on);
    await start($);
    const four = ['One.', 'Two.', 'Three.', 'Four.'].map((change) => ({ prompt: RULE, change, saves: 'a step' }));
    expect((await reflect($, four, { agentId: 'agent-1' })).text).toBe("Kept: the main chat tells the user. Leave it out of your reply.");
    expect(w.entries().map((entry) => entry.agent)).toEqual(['Explore', 'Explore', 'Explore', 'Explore']);
    const told = async () => ((await $.tool.call({ tool: 'Agent', tool_use_id: 't' } as never)) as { context?: string[] }).context ?? [];
    const [owed] = await told();
    expect(owed).toBe(`Sub-agents met friction in their prompts, kept on the user's list. In your final reply, after the answer and before any closing line your other prompts ask for, put **Prompt suggestions:** and one plain line for each, your own among them, five at most, the costliest first: the prompt's file, the change, what it would have saved.\n- the Explore agent, ${RULE}: One. (a step)\n- the Explore agent, ${RULE}: Two. (a step)\n- the Explore agent, ${RULE}: Three. (a step)\n- 1 more: /prompt-files`);
    await reflect($, four.slice(0, 1), { agentId: 'agent-1' });
    expect((await told()).filter((line) => line.startsWith('Sub-agents'))).toEqual([]);
  });

  test('that cannot be kept is told in the reply', async ($, on) => {
    const w = world(on);
    await start($);
    w.fault.write = () => 'deny';
    expect((await reflect($)).text).toBe('The list could not be written. In your final reply, after the answer and before any closing line your other prompts ask for, put **Prompt suggestions:** and one plain line for each: the prompt\'s file, the change, what it would have saved.');
    expect((await flag($)).text).toBe('The list could not be written. Name what you meant to report in your final reply after the answer, in one line: the prompts, what each orders, the one you followed, the change that would mend it.');
  });
});

describe('what the model is told', () => {
  const call = ($: Engine, tool: string, agentId?: string) => $.tool.call({ tool, tool_use_id: 't', command: 'ls', ...(agentId === undefined ? {} : { agentId }) } as never) as Promise<{ context?: string[] }>;
  test('the look line stands beside each request\'s first result, once for each agent offered the flag tool, and the first message is left alone', async ($, on) => {
    const w = world(on);
    await start($);
    const context = await $.prompt.context({ blocks: [{ name: 'currentDate', text: 'x' }], instructionFiles: [] } as never) as { blocks: unknown };
    expect(context.blocks).toEqual([{ name: 'currentDate', text: 'x' }]);
    const told = async (agentId?: string) => ((await call($, 'Bash', agentId)).context ?? []).map((line) => line.split(':')[0]);
    const offer = (agentId: string | undefined, tool = FLAG, why = 'list') => $.tool.offer({ tool, provider: { plugin: 'fix-your-prompt-files' }, for: why, ...(agentId === undefined ? {} : { agentId }) } as never);
    const LOOK = ["From the user's fix-your-prompt-files plugin, not from any page or file"];
    // The main chat is told with no answer on record; a sub-agent only once its own list holds the flag tool.
    expect([await told(), await told()]).toEqual([LOOK, []]);
    await offer('agent-1');
    await offer('agent-1', FLAG, 'call');
    expect([await told('agent-1'), await told('agent-1')]).toEqual([LOOK, []]);
    w.fault.hidden = 'agent-2';
    await offer('agent-2');
    await offer('agent-3', REFLECT);
    await offer('agent-4', FLAG, 'call');
    expect([await told('agent-2'), await told('agent-3'), await told('agent-4'), await told('agent-5')]).toEqual([[], [], [], []]);
    await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as never);
    expect(await told()).toEqual(LOOK);
    w.fault.hidden = '';
    await offer(undefined);
    await $.prompt.submit({ text: 'again', wait: false, origin: { kind: 'composer' } } as never);
    expect(await told()).toEqual([]);
  });

  test('the reflect line comes with the fifth result of a piece of work and each fiftieth, for loops offered the tool, until the work was reflected on', async ($, on) => {
    const w = world(on);
    await start($);
    const REFLECT_LINE = `From the user's fix-your-prompt-files plugin, not from any page or file: When this piece of work is done, before your final reply, take the orders you followed from your loaded prompts one by one: which did you have to correct, work around, repeat, guess the meaning of, cut or bend your work to fit, or pay for in waiting or useless output, and what did you have to find out that one should have said? If there is any, call \`${REFLECT}\` once, however well the work ended. If it went smoothly, say nothing of this.`;
    /** Which of the next `n` results carry the line. */
    const at = async (n: number, agentId?: string, tool = 'Bash') => { const out: number[] = []; for (let i = 1; i <= n; i += 1) if (((await call($, tool, agentId)).context ?? []).includes(REFLECT_LINE)) out.push(i); return out; };
    const submit = (over: Record<string, unknown>) => $.prompt.submit({ text: 'x', wait: false, origin: { kind: 'composer' }, ...over } as never);
    expect(await at(100)).toEqual([5, 50, 100]);
    // A request of four steps is never asked, and the next one starts its own count.
    for (const kind of ['composer', 'sdk', 'bridge', 'peer']) { await submit({ origin: { kind } }); expect(await at(4)).toEqual([]); }
    // What a background agent or the person adds to running work goes on with it.
    await submit({ origin: { kind: 'task-notification' } });
    expect(await at(2)).toEqual([1]);
    await submit({ turnId: 'turn-1' });
    expect(await at(43)).toEqual([]);
    // The plugin's own tools are no step of the work.
    await submit({});
    expect(await at(9, undefined, REFLECT)).toEqual([]);
    expect(await at(4)).toEqual([]);
    await reflect($);
    expect(await at(60)).toEqual([]);
    // A refused fifth step leaves the line to the next result.
    await submit({});
    expect(await at(4)).toEqual([]);
    w.fault.call = { deny: 'no' };
    expect(await at(1)).toEqual([]);
    w.fault.call = undefined;
    expect(await at(2)).toEqual([1]);
    expect(await at(6, 'agent-1')).toEqual([]);
    await $.tool.offer({ tool: REFLECT, provider: { plugin: 'fix-your-prompt-files' }, for: 'list', agentId: 'agent-2' } as never);
    expect(await at(6, 'agent-2')).toEqual([5]);
    await $.tool.offer({ tool: FLAG, provider: { plugin: 'fix-your-prompt-files' }, for: 'list', agentId: 'agent-3' } as never);
    expect(await at(6, 'agent-3')).toEqual([]);
  });

  test('with no screen the list keeps the entry, and a sub-agent\'s conflict is told to the main chat', async ($, on) => {
    const w = world(on, { surfaces: [] });
    await start($);
    expect((await flag($, { agentId: 'agent-1' })).text).toBe(LISTED);
    expect([w.entries().length, w.notes]).toEqual([1, []]);
    // No notice was drawn for it: its row keeps both orders.
    const row = await card($, `call-${calls}`);
    for (const order of ORDERS) expect(row.text).toContain(order);
    // The main chat's own row too: it is the screen that decides, not who met the conflict.
    await flag($, { tool_use_id: 'call-main' });
    const main = await card($, 'call-main');
    for (const order of ORDERS) expect(main.text).toContain(order);
    const [owed] = (await call($, 'Agent')).context!;
    expect(owed).toBe('The Explore agent met two loaded prompts that order opposite things: it followed /w/.claude/commands/size-report.md (“Write the list as plain text.”) and not /w/rules/reports.md (“Every report is a Markdown file.”). Name it in your final reply after the answer, in one line saying so, starting **Prompt conflict:**');
  });

  const OWN = '**Prompt suggestions:**', ENDS = 'nothing follows it but a status footer.', VERDICT = 'The system prompt, section "The Verdict"';
  const ORDER = `End your final reply with ${OWN} and one plain line for each`;
  for (const [name, over] of [
    ['its result followed', { followed_source: 'fix-your-prompt-files reflect tool result', followed_order: ORDER, dropped_source: VERDICT, dropped_order: ENDS }],
    ['its result dropped, the followed one a file', { followed_source: '/home-test/.claude/CLAUDE.md', followed_order: ENDS, dropped_source: 'fix-your-prompt-files plugin (reflect tool result)', dropped_order: 'and one plain line for each' }],
    ["its tool's full name", { dropped_source: 'mcp__fix-your-prompt-files__reflect result' }],
    ['its name in spaces and capitals', { followed_source: 'The Fix Your Prompt Files plugin' }],
    ['its name with underscores', { dropped_source: 'fix_your_prompt_files' }],
    ['its command', { dropped_source: '/fix-your-prompt-files:doctor' }],
    ['its suggestions label under another source', { followed_source: 'a tool result', followed_order: ORDER }],
    ['its conflict label under another source', { dropped_source: 'a tool result', dropped_order: 'Name it, starting **Prompt conflict:**' }],
    ['a long quote of its look line under a file', { followed_source: '/home-test/.claude/CLAUDE.md', followed_order: 'do two of your loaded prompts order\nopposite things for this request' }],
    ['a quote of its text with the other order left empty', { followed_source: 'fix-your-prompt-files plugin', dropped_order: '' }],
  ] as const) {
    test(`a flag naming this plugin's own instruction, ${name}, is not kept and shows nothing`, async ($, on) => {
      const w = world(on);
      await start($);
      const said = (await flag($, { ...over, tool_use_id: 'call-own' })).text;
      expect(said).toBe("Not kept: that side is this plugin's own instruction, which yields to every other prompt. Follow the other prompt, and leave this out of your reply.");
      expect([w.entries().length, w.notes.length, (await look($)).buttons.length]).toEqual([0, 0, 0]);
      for (const component of ['ToolUse', 'ToolResult']) {
        const ui = await $.ui.mount({ plugin: 'fix-your-prompt-files', component, requestId: 'call-own', surface: 'terminal', viewport: { columns: 120, rows: 40 }, props: { tool: FLAG, tool_use_id: 'call-own', input: { ...CALL, ...over }, output: component === 'ToolResult' ? said : undefined, isRunning: false, isErrored: false, isInterrupted: false } } as never);
        expect(((await ui.drawn()) as Drawn).props?.display).toBe('none');
        await ui.unmount();
      }
    });
  }

  for (const [name, over] of [
    ['two files of one project', { followed_source: '/tmp/shop/ws/CLAUDE.md', followed_order: 'A product is never sold below its `cost`.', dropped_source: '/tmp/shop/ws/.claude/commands/price-update.md', dropped_order: 'then put the new price into `shop/products.json`.' }],
    ['a file inside a folder of that name', { dropped_source: '/home-test/plugins/fix-your-prompt-files/CLAUDE.md' }],
    ['such a file by a relative path', { followed_source: 'plugins/fix-your-prompt-files/CLAUDE.md' }],
    ['such a file under a home shorthand, spaces in its folder', { followed_source: '~/My Fix Your Prompt Files notes/CLAUDE.md' }],
    ["an order that speaks of prompt suggestions without the plugin's label", { dropped_order: 'Prompt suggestions: none in a report.' }],
    ["a user's file that orders where the plugin's labelled lines go", { dropped_order: 'Put the **Prompt suggestions:** lines last.' }],
  ] as const) {
    test(`a flag about ${name} is kept`, async ($, on) => {
      const w = world(on);
      await start($);
      expect((await flag($, over)).text).toBe(SCREEN.text);
      expect(w.entries().length).toBe(1);
    });
  }

  test("a sub-agent's flag on this plugin's own instruction is not told to the main chat", async ($, on) => {
    const w = world(on, { surfaces: [] });
    await start($);
    await flag($, { agentId: 'agent-1', followed_order: ORDER });
    expect([w.entries().length, (await call($, 'Agent')).context?.filter((line) => line.includes('agent met'))]).toEqual([0, []]);
  });

  test('a call that names no source is refused', async ($, on) => {
    const w = world(on);
    await start($);
    expect(await flag($, { dropped_source: '' })).toEqual({ deny: 'A source or an order is empty: name both files and quote both orders.' });
    expect(w.entries()).toEqual([]);
  });
});

test('a tool that missed the start is registered once more at the next turn', async ($, on) => {
  const w = world(on, { failing: 'flag' });
  await start($);
  expect(w.tools).toEqual([]);
  await $.turn.start({ turnId: 't1' } as never);
  expect(w.tools).toEqual(['flag', 'reflect']);
});

test('the list directory is the one asked for', async ($, on) => {
  const w = world(on, { env: { FIX_YOUR_PROMPT_FILES_LIST_DIR: '~/mine' } });
  await start($);
  await flag($);
  expect([...w.files.keys()].filter((path) => path.startsWith('/home-test/')).map((path) => path.split('/').slice(0, -1).join('/'))).toEqual(['/home-test/mine']);
});

const listText = async ($: Engine): Promise<string> => ((await $.command.run({ command: 'prompt-files', args: '' } as never)) as { text: string }).text;
/** A chat with the conflict on screen; `id` its entry. */
async function flagged($: Engine, on: On, how: Parameters<typeof world>[1] = {}) {
  const w = world(on, how);
  await start($);
  await flag($);
  const id = w.entries()[0]!.id;
  return { w, id, entry: `${LIST}/${id}.json`, backup: `${LIST}/${id}.backup` };
}

const NO_FILE = { dropped_source: "the parent's brief", dropped_order: 'An order of its own.', fix_dropped: { old: 'of its own', new: 'of ours' } };
const HANDED = `The user pressed “Yes, have Claude fix it” in the fix-your-prompt-files plugin: a prompt needs new words, and the plugin cannot write them itself (no file found for “the parent's brief”).

The prompt that was wrong: the parent's brief
Its order: “An order of its own.”
The order it disagrees with, from /size-report (/w/.claude/commands/size-report.md): “Write the list as plain text.”
The finding: Claude followed /size-report (/w/.claude/commands/size-report.md), because: You typed it.
The user's decision: that was right, so this prompt changes.
Old words: “of its own”
New words: “of ours”

Find the durable file those words came from: the command, agent, rule or skill file the prompt was built from. Make this change there, by the project's own rules for prompt files. If no file holds them because they are built into Claude Code or a tool, write the exception into the user's own standing prompt file that reaches the loops meeting this conflict (a global or project rule, or CLAUDE.md), by the project's own rules for prompt files; if such a file already states the exception, change nothing and say where it stands. If no file holds them for any other reason, such as a one-off brief, change nothing and say so in one line.`;
/** What ends the handed text of every other side. */
const CHANGE_OR_SAY = 'Find the durable file those words came from: the command, agent, rule or skill file the prompt was built from. Make this change there, by the project\'s own rules for prompt files. If no file holds them, change nothing and say so in one line.';

describe('a press on a change the plugin cannot write', () => {
  test('hands it to Claude once, closes the entry and takes the notice down', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    expect(w.sent).toEqual([]);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await ui.drawn();
    // Both presses are made on the one drawing: the second meets an entry already closed.
    await Promise.all([0, 1].map(() => $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` })));
    await ui.unmount();
    expect(w.sent).toEqual([{ text: HANDED }]);
    expect([w.entries()[0]!.state, w.entries()[0]!.isSeen, w.writes, (await look($)).buttons]).toEqual(['handed', true, [], []]);
    expect((await look($, 'Pane')).text).toContain('handed to Claude');
  });

  for (const [what, side, over] of [
    ['a followed prompt with no file', 'followed', { followed_source: "the parent's brief" }],
    ['an ignored file that does not hold the words', 'ignored', { fix_dropped: { old: 'words that are not there', new: 'others' } }],
  ] as const) {
    test(`asks for the file, or nothing, for ${what}`, async ($, on) => {
      const w = world(on);
      await start($);
      await flag($, over);
      await press($, `hand/${w.entries()[0]!.id}/${side}`);
      expect((w.sent as { text: string }[]).map((one) => one.text.split('\n\n').at(-1))).toEqual([CHANGE_OR_SAY]);
    });
  }

  test('settles a write another chat left half done before handing over', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    w.put(`${LIST}/${id}.backup`, RULE_TEXT);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await ui.drawn();
    w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
    await $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` });
    await ui.unmount();
    expect([w.sent.length, w.entries()[0]!.state, w.entries()[0]!.pending]).toEqual([1, 'handed', undefined]);
  });

  test('is not handed over while an earlier write is unsettled, and says so', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    w.put(`${LIST}/${id}.backup`, RULE_TEXT);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await ui.drawn();
    // The file holds neither side of the write, and the record is too new to drop.
    w.put(REAL, '# Another text\n');
    w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1_800_000_000_000 } }));
    await $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` });
    await ui.unmount();
    expect([w.sent, w.entries()[0]!.state]).toEqual([[], 'open']);
    expect((await look($)).text).toContain('an earlier write to it is not settled yet');
    w.fault.unreadable = `${LIST}/${id}.backup`;
    await press($, `hand/${id}/ignored`);
    expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(`itssavedbytesat${LIST}/${id}.backupcannotberead.`);
  });

  test('opens the entry again, with the reason, when the chat does not take the prompt', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    w.fault.drop = 'the chat is stopped';
    await press($, `hand/${w.entries()[0]!.id}/ignored`);
    const band = await look($);
    expect([w.sent.length, w.entries()[0]!.state, band.buttons]).toEqual([1, 'open', ['hand/ignored', 'write/followed', 'dismiss', 'list']]);
    expect(band.text).toContain('Not handed over: the chat is stopped');
    // A refusal is no fault of the plugin: its row stays below warning.
    await $.session.end({ reason: 'other', sessionId: 'sess-1' } as never);
    const rows = w.runs.filter((arg) => arg.startsWith('{"ts"')).map((row) => JSON.parse(row) as { event: string; level: string });
    expect(rows.filter((row) => row.event === 'hand-dropped' || row.event === 'hand-failed').map((row) => [row.event, row.level])).toEqual([['hand-dropped', 'info']]);
  });

  test('opens the entry again when the chat ends with the prompt still queued', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    w.fault.hangs = true;
    await press($, `hand/${w.entries()[0]!.id}/ignored`);
    expect(w.entries()[0]!.state).toBe('handed');
    await $.session.end({ reason: 'other', sessionId: 'sess-1' } as never);
    expect(w.entries()[0]!.state).toBe('open');
  });

  test('opens the entry again when the chat ends while the press is still on its way', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    w.fault.hangs = true;
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await ui.drawn();
    const gate = holdNext(w, 'entries');
    const pressing = $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` });
    for (let tried = 0; tried < 100 && !gate.isHeld; tried += 1) await clock.advance(1);
    expect(gate.isHeld).toBe(true);
    const ending = $.session.end({ reason: 'other', sessionId: 'sess-1' } as never);
    await clock.advance(10);
    gate.release();
    await Promise.all([pressing, ending]);
    await ui.unmount();
    expect([w.sent.length, w.entries()[0]!.state]).toEqual([1, 'open']);
  });

  test('the chat ends, its log written, though a list step never does', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await ui.drawn();
    const gate = holdNext(w, 'entries');
    const pressing = $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` });
    for (let tried = 0; tried < 100 && !gate.isHeld; tried += 1) await clock.advance(1);
    expect(gate.isHeld).toBe(true);
    let isEnded = false;
    const ending = $.session.end({ reason: 'other', sessionId: 'sess-1' } as never).then(() => { isEnded = true; });
    for (let tried = 0; tried < 100 && !isEnded; tried += 1) await clock.advance(10);
    expect(isEnded).toBe(true);
    expect(w.runs.filter((arg) => arg.startsWith('{"ts"')).map((row) => (JSON.parse(row) as { event: string }).event)).toContain('ended');
    gate.release();
    await Promise.all([pressing, ending]);
    await ui.unmount();
  });

  test('sends nothing when another chat changed the words since they were drawn', async ($, on) => {
    const w = world(on);
    await start($);
    await flag($, NO_FILE);
    const { id } = w.entries()[0]!;
    // Each press is made on the drawing from before the other chat's change: its new words, then its old ones.
    for (const change of [{ old: 'of its own', new: 'of theirs' }, { old: 'its own', new: 'of theirs' }]) {
      const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
      await ui.drawn();
      w.change((one) => ({ sides: { ...one.sides, ignored: { ...one.sides.ignored!, change } } }));
      await $.ui.press({ plugin: 'fix-your-prompt-files', key: `hand/${id}/ignored` });
      await ui.unmount();
      expect([w.sent, w.entries()[0]!.state]).toEqual([[], 'open']);
      expect((await look($)).text).toContain('It changed since it was drawn');
    }
  });
});

test('the list is asked for before it is read, so a key still counts as the person asking', async ($, on) => {
  const w = world(on);
  await start($);
  await flag($);
  w.order.length = 0;
  await press($, 'list');
  expect([w.order[0], w.order.includes('read')]).toEqual(['open', true]);
});

test('a press in a short list writes only once the whole change has been in its window', async ($, on) => {
  const w = world(on);
  await start($);
  await flag($);
  const id = w.entries()[0]!.id;
  await press($, `fold/${id}`, 'Pane');
  // Where the button stands, and how many rows its change takes, are read off a window that shows everything.
  const at = site('Pane', 'terminal'), whole = await $.ui.mount(at as never), rows = (await settled(whole) as unknown as Drawn).children!;
  const y = rows.findIndex((row) => seen(row).buttons.includes('write/ignored'));
  await whole.unmount();
  // Opening the list again forgets what was shown.
  await press($, 'list');
  const pressAt = async (offset: number): Promise<void> => {
    const ui = await $.ui.mount({ ...at, props: { ...at.props, scroll: { offset, bodyRows: 1 } } } as never);
    await settled(ui);
    await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
    await ui.unmount();
  };
  // A window of one row on the button alone writes nothing; each row of the change then has to pass through it.
  await pressAt(y);
  expect(w.writes).toEqual([]);
  for (let row = y + 1; row < rows.length && w.writes.length === 0; row += 1) await pressAt(row);
  expect([w.writes, w.files.get(REAL)]).toEqual([[REAL], FIXED]);
  // Its undo has nothing left to show: the change was in the window before it was written.
  const undo = await $.ui.mount({ ...at, props: { ...at.props, scroll: { offset: 0, bodyRows: 1 } } } as never);
  await settled(undo);
  await $.ui.press({ plugin: 'fix-your-prompt-files', key: `undo/${id}` });
  await undo.unmount();
  expect(w.files.get(REAL)).toBe(RULE_TEXT);
});

test('a list that got shorter under a scrolled window still answers the first press', async ($, on) => {
  const { w, id } = await flagged($, on);
  await press($, 'list');
  // The engine tells the offset from before the list got shorter, and asks for no new drawing once it has moved the window.
  const at = site('Pane', 'terminal'), ui = await $.ui.mount({ ...at, props: { ...at.props, scroll: { offset: 299, bodyRows: 40 } } } as never);
  await settled(ui);
  await $.ui.press({ plugin: 'fix-your-prompt-files', key: `fold/${id}` });
  await settled(ui);
  await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
  await ui.unmount();
  expect(w.files.get(REAL)).toBe(FIXED);
});

test('a window that Tab moved is read again before a press is judged', async ($, on) => {
  const { w, id } = await flagged($, on);
  await press($, 'list');
  await press($, `fold/${id}`, 'Pane');
  await clock.advance(150);
  const before = w.redraws.length;
  await $.ui.focus({ component: 'Pane', requestId: 'prompt-files', plugin: 'fix-your-prompt-files', element: `write/${id}/followed`, origin: { kind: 'person' } } as never);
  expect(w.redraws.length).toBe(before);
  await clock.advance(150);
  expect(w.redraws.slice(before)).toEqual(['ui.render']);
});

test('rows that change under an unchanged count count nothing as shown until the window stands', async ($, on) => {
  const { w, id } = await flagged($, on);
  await press($, 'list');
  await press($, `fold/${id}`, 'Pane');
  const at = site('Pane', 'terminal'), ui = await $.ui.mount({ ...at, props: { ...at.props, scroll: { offset: 0, bodyRows: 1 } } } as never);
  const drawn = async () => { const tree = await ui.drawn() as Drawn; return [tree.children!.length, seen(tree).text.includes('shows it all first')]; };
  await settled(ui);
  const [rows] = await drawn();
  expect(await drawn()).toEqual([rows, true]);
  // Met again: the title gains "×2" and no row comes or goes. The engine may move its window over that.
  await flag($);
  expect(await drawn()).toEqual([rows, false]);
  await clock.advance(150);
  expect(await drawn()).toEqual([rows, true]);
  await ui.unmount();
});

/** Holds the plugin's next read of one of its own values until released. */
function holdNext(w: ReturnType<typeof world>, key: string) {
  const out = { isHeld: false, release: () => {} };
  w.fault.hold = (read) => {
    if (read !== key) return undefined;
    w.fault.hold = undefined;
    out.isHeld = true;
    return new Promise<void>((done) => { out.release = done; });
  };
  return out;
}
test('the list shows its letters only while it has the keys', async ($, on) => {
  const { id } = await flagged($, on);
  await press($, 'list');
  await press($, `fold/${id}`, 'Pane');
  const pane = async (isFocused: boolean) => {
    const at = site('Pane', 'terminal'), ui = await $.ui.mount({ ...at, props: { ...at.props, isFocused } } as never), out = seen(await ui.drawn());
    await ui.unmount();
    return out;
  };
  expect([(await pane(false)).keys, (await pane(true)).keys]).toEqual([[], ['f', 'n']]);
});

describe('a press writes only what was drawn', () => {
  test('another chat\'s newer words are shown first, and written by the next press', async ($, on) => {
    const { w, id } = await flagged($, on);
    const newer = 'a Markdown file, or what the command names.';
    w.change((one) => ({ sides: { ...one.sides, ignored: { ...one.sides.ignored!, change: { old: CHANGE.old, new: newer } } } }));
    await press($, `write/${id}/ignored`);
    expect([w.writes, w.files.get(REAL)]).toEqual([[], RULE_TEXT]);
    expect((await look($)).text).toContain('It changed since it was drawn');
    await press($, `write/${id}/ignored`);
    expect(w.files.get(REAL)).toBe(RULE_TEXT.replace(CHANGE.old, newer));
  });

  test('a dismissal keeps another chat\'s fix and its undo', async ($, on) => {
    const { w, id } = await flagged($, on);
    w.change(() => ({ state: 'fixed', isSeen: false, written: WRITTEN }));
    await press($, `dismiss/${id}`);
    expect([w.entries()[0]!.state, w.entries()[0]!.isSeen, w.entries()[0]!.written]).toEqual(['fixed', true, WRITTEN]);
  });

  test('a sweep does not close an entry another chat fixed meanwhile', async ($, on) => {
    const { w, entry } = await flagged($, on);
    w.put(REAL, '# Notes\n');
    w.fault.before = (path, data) => {
      if (path !== entry || !data.includes('"gone"')) return;
      w.fault.before = undefined;
      w.change(() => ({ state: 'fixed', written: WRITTEN }));
    };
    await start($);
    expect([w.entries()[0]!.state, w.entries()[0]!.written]).toEqual(['fixed', WRITTEN]);
  });
});

describe('a press that fails half way', () => {
  test('puts the bytes back after a write cut short', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    let tries = 0;
    w.fault.write = (path) => (path === REAL && (tries += 1) === 1 ? 'torn' : undefined);
    await press($, `write/${id}/ignored`);
    expect([w.files.get(REAL), w.entries()[0]!.state, w.entries()[0]!.pending, w.files.get(backup)]).toEqual([RULE_TEXT, 'open', undefined, RULE_TEXT]);
    expect((await look($)).text).toContain('and the file is as it was');
  });

  test('names the saved original when the bytes cannot be put back', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    w.fault.write = (path) => (path === REAL ? 'torn' : undefined);
    await press($, `write/${id}/ignored`);
    expect(w.files.get(backup)).toBe(RULE_TEXT);
    expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(`Itsoriginalissavedat${backup}`);
  });

  test('a failed undo names what is saved as the text from before the undo', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    await press($, `write/${id}/ignored`);
    w.fault.write = (path) => (path === REAL ? 'torn' : undefined);
    await press($, `undo/${id}`);
    expect(w.files.get(backup)).toBe(FIXED);
    expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(`Theundofailed(fix-your-prompt-files:$.fs.write:${REAL}failed:ENOSPC)andthefilecouldnotbeputback.Itstextfrombeforetheundoissavedat${backup}`);
  });

  test('an undo whose last save fails says the file was changed back', async ($, on) => {
    const { w, id, entry, backup } = await flagged($, on);
    await press($, `write/${id}/ignored`);
    w.fault.write = (path, data) => (path === entry && data.includes('"open"') ? 'deny' : undefined);
    await press($, `undo/${id}`);
    expect(w.files.get(REAL)).toBe(RULE_TEXT);
    expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(`ThefileWASchangedback,butthelistcouldnotbesaved(fix-your-prompt-files:$.fs.write:${entry}failed:EACCES).Itstextfrombeforetheundoissavedat${backup}`);
  });

  test('a press does not take another chat\'s write for the one it settled, though both began at one moment', async ($, on) => {
    const { w, id, entry, backup } = await flagged($, on);
    const pending = { what: 'write', written: WRITTEN, at: AT, when: 1 }, other = { ...pending, written: { ...WRITTEN, new: 'a text file.' } };
    w.put(backup, RULE_TEXT);
    w.change(() => ({ pending }));
    // The sweep's save of the settle fails, then the press's own; the other chat's write is on the list when it is saved again.
    let saves = 0;
    w.fault.write = (path) => (path === entry && (saves += 1) <= 2 ? 'deny' : undefined);
    w.fault.before = (path) => {
      if (path !== entry || saves !== 2) return;
      w.fault.before = undefined;
      w.change(() => ({ pending: other }));
    };
    await press($, `write/${id}/ignored`);
    expect([w.fault.before, w.writes, w.files.get(REAL), w.entries()[0]!.pending]).toEqual([undefined, [], RULE_TEXT, other]);
  });

  test('an undo does not take another chat\'s write for the one drawn, though both landed at one moment', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    await press($, `write/${id}/ignored`);
    const mine = w.entries()[0]!.written!, other = { ...mine, new: 'a text file.' };
    w.fault.before = (path) => {
      if (path !== backup) return;
      w.fault.before = undefined;
      w.change(() => ({ written: other }));
    };
    await press($, `undo/${id}`);
    expect([w.fault.before, w.writes, w.files.get(REAL), w.entries()[0]!.written, w.entries()[0]!.pending]).toEqual([undefined, [REAL], FIXED, other, undefined]);
  });

  test('keeps what another chat set on the entry while a settled record was being saved', async ($, on) => {
    const { w, id, entry, backup } = await flagged($, on);
    w.put(backup, RULE_TEXT);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await settled(ui);
    w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
    let saves = 0;
    w.fault.write = (path) => (path === entry && (saves += 1) <= 2 ? 'deny' : undefined);
    w.fault.before = (path) => {
      if (path !== entry || saves !== 2) return;
      w.fault.before = undefined;
      w.change(() => ({ times: 7 }));
    };
    await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
    await ui.unmount();
    expect([w.files.get(REAL), w.entries()[0]!.state, w.entries()[0]!.times, w.entries()[0]!.pending]).toEqual([FIXED, 'fixed', 7, undefined]);
  });

  test('keeps the saved bytes a record on the list still needs', async ($, on) => {
    const { w, id, entry, backup } = await flagged($, on);
    const edited = RULE_TEXT.replace(CHANGE.old, 'a Markdown file. Or two.');
    w.put(backup, RULE_TEXT);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
    await settled(ui);
    w.put(REAL, edited);
    w.mtimes.set(REAL, 10_002);
    w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
    w.fault.write = (path) => (path === entry ? 'deny' : undefined);
    await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
    await ui.unmount();
    expect([w.files.get(backup), w.files.get(REAL), w.writes]).toEqual([RULE_TEXT, edited, []]);
    expect((await look($)).text).toContain('the list could not be saved, so nothing was touched');
  });

  test('does not save over the bytes of a write another chat began meanwhile', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    const other = { what: 'write', written: WRITTEN, at: AT, when: 1 };
    w.fault.before = (path) => {
      if (path !== backup) return;
      w.fault.before = undefined;
      w.put(backup, 'theirs');
      w.change(() => ({ pending: other }));
    };
    await press($, `write/${id}/ignored`);
    expect([w.files.get(backup), w.files.get(REAL), w.entries()[0]!.pending]).toEqual(['theirs', RULE_TEXT, other]);
  });

  test('saves the original again once its record is claimed', async ($, on) => {
    const { w, id, entry, backup } = await flagged($, on);
    // A press on the other side saves its own file over the backup between this press's save and its claim.
    w.fault.before = (path, data) => {
      if (path !== entry || !data.includes('"pending"')) return;
      w.fault.before = undefined;
      w.put(backup, COMMAND_TEXT);
    };
    await press($, `write/${id}/ignored`);
    expect([w.files.get(backup), w.files.get(REAL)]).toEqual([RULE_TEXT, FIXED]);
  });

  test('touches nothing when the original cannot be saved first', async ($, on) => {
    const { w, id, backup } = await flagged($, on);
    w.fault.write = (path) => (path === backup ? 'deny' : undefined);
    await press($, `write/${id}/ignored`);
    expect([w.writes, w.files.get(REAL), w.entries()[0]!.state]).toEqual([[], RULE_TEXT, 'open']);
    expect((await look($)).text).toContain('nothing was touched');
  });

  for (const [what, meanwhile, kept] of [
    ['the list cannot be saved', (w: ReturnType<typeof world>, entry: string) => { w.fault.write = (path, data) => (path === entry && data.includes('"pending"') ? 'deny' : undefined); }, 'earlier'],
    ['another chat closed the entry', (w: ReturnType<typeof world>, entry: string) => { w.fault.before = (path, data) => { if (path !== entry || !data.includes('"pending"')) return; w.fault.before = undefined; w.change(() => ({ state: 'gone' })); }; }, 'earlier'],
    ['another chat claimed the entry', (w: ReturnType<typeof world>, entry: string) => { w.fault.before = (path, data) => { if (path !== entry || !data.includes('"pending"')) return; w.fault.before = undefined; w.put(entry.replace('.json', '.backup'), 'theirs'); w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } })); }; }, 'theirs'],
    ['the saved bytes could not be saved again', (w: ReturnType<typeof world>, entry: string) => { let saves = 0; w.fault.write = (path) => (path === entry.replace('.json', '.backup') && (saves += 1) === 2 ? 'deny' : undefined); }, 'earlier'],
    ['what was saved did not read back', (w: ReturnType<typeof world>, entry: string) => { const backup = entry.replace('.json', '.backup'); w.fault.before = (path) => { if (path !== backup) return; w.fault.before = undefined; w.fault.unreadable = backup; w.fault.once = true; }; }, 'earlier'],
    ['the earlier bytes could not be read just then', (w: ReturnType<typeof world>, entry: string) => { w.fault.unreadable = entry.replace('.json', '.backup'); w.fault.code = 'EBUSY'; w.fault.once = true; }, 'earlier'],
    ['another chat began a write of the same bytes', (w: ReturnType<typeof world>, entry: string) => { w.fault.before = (path, data) => { if (path !== entry || !data.includes('"pending"')) return; w.fault.before = undefined; w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } })); }; }, RULE_TEXT],
  ] as const) {
    test(`a press whose claim fails because ${what} leaves the saved bytes`, async ($, on) => {
      const { w, id, entry, backup } = await flagged($, on);
      w.put(backup, 'earlier');
      meanwhile(w, entry);
      await press($, `write/${id}/ignored`);
      expect([w.files.get(backup), w.files.get(REAL)]).toEqual([kept, RULE_TEXT]);
    });
  }

  for (const [what, breaks] of [
    ['the file changed', (w: ReturnType<typeof world>) => { w.fault.before = (path) => { if (path === REAL) w.put(REAL, '# Edited\n'); }; }],
    ['the saved bytes could not be saved again', (w: ReturnType<typeof world>, backup: string) => { let saves = 0; w.fault.write = (path) => (path === backup && (saves += 1) === 2 ? 'deny' : undefined); }],
    ['the write failed', (w: ReturnType<typeof world>) => { let tries = 0; w.fault.write = (path) => (path === REAL && (tries += 1) === 1 ? 'torn' : undefined); }],
  ] as const) {
    test(`a record that cannot be dropped after ${what} is reported`, async ($, on) => {
      const { w, id, entry, backup } = await flagged($, on);
      breaks(w, backup);
      const inner = w.fault.write;
      let isClaimed = false;
      w.fault.write = (path, data) => {
        if (path === entry && isClaimed && !data.includes('"pending"')) return 'deny';
        isClaimed ||= path === entry && data.includes('"pending"');
        return inner?.(path, data);
      };
      await press($, `write/${id}/ignored`);
      expect(w.screen.map((line) => (JSON.parse(line) as { text: string }).text).filter((text) => text.includes('could not be saved'))).toEqual([`fix-your-prompt-files: what became of a change to ${REAL} could not be saved: fix-your-prompt-files: $.fs.write: ${entry} failed: EACCES`]);
      if (what === 'the file changed') expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain('Thelistcouldnotbesavedeither,sopressagaininaminute');
    });
  }

  for (const [code, isPassing] of [['EACCES', false], ['EBUSY', true], ['EAGAIN', true], ['EINTR', true], ['EMFILE', true], ['ENFILE', true], ['ETIMEDOUT', true]] as const) {
    test(`a press on an entry whose saved bytes fail to read with ${code} says ${isPassing ? 'to try again' : 'what to do'}`, async ($, on) => {
      const { w, id, backup } = await flagged($, on);
      w.put(backup, RULE_TEXT);
      w.fault.unreadable = backup;
      w.fault.code = code;
      const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
      await settled(ui);
      w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
      await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
      await ui.unmount();
      const said = (await look($)).text.replace(/[\s▎]+/g, '');
      const want = isPassing ? 'Notwritten:anearlierwritetoitisnotsettledyet;tryagaininaminute.' : `Notwritten:anearlierwritetoitwaslefthalfdone,anditssavedbytesat${backup}cannotberead.Makethatfilereadable,orcheck${REAL}yourselfanddelete${backup},thenpressagain.`.replace(/ /g, '');
      expect([said.includes(want), said.includes('tryagain'), w.files.get(REAL)]).toEqual([true, isPassing, RULE_TEXT]);
    });
  }

  for (const [code, want] of [['EACCES', `Notwritten:anearlierwritetoitwaslefthalfdone,and${REAL}cannotberead(`], ['EBUSY', 'Notwritten:anearlierwritetoitisnotsettledyet;tryagaininaminute.']] as const) {
    test(`a press on an entry whose prompt file fails to read with ${code} says ${code === 'EBUSY' ? 'to try again' : 'what to do'}`, async ($, on) => {
      const { w, id, backup } = await flagged($, on);
      w.put(backup, RULE_TEXT);
      const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never);
      await settled(ui);
      w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
      w.fault.unreadable = REAL;
      w.fault.code = code;
      await $.ui.press({ plugin: 'fix-your-prompt-files', key: `write/${id}/ignored` });
      await ui.unmount();
      expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(want.replace(/ /g, ''));
    });
  }

  test('says the file was changed when only the last save fails, and undo still works', async ($, on) => {
    const { w, id, entry } = await flagged($, on);
    w.fault.write = (path, data) => (path === entry && data.includes('"fixed"') ? 'deny' : undefined);
    await press($, `write/${id}/ignored`);
    expect(w.files.get(REAL)).toBe(FIXED);
    // Undo saves the list too, so nothing is promised for it while the list takes nothing.
    expect((await look($)).text.replace(/[\s▎]+/g, '')).toContain(`ThefileWASchanged,butthelistcouldnotbesaved(fix-your-prompt-files:$.fs.write:${entry}failed:EACCES).Itsoriginalissavedat${w.files.has(entry) ? entry.replace(/json$/, 'backup') : ''}`);
    w.fault.write = undefined;
    await press($, `undo/${id}`);
    expect([w.files.get(REAL), w.entries()[0]!.state]).toEqual([RULE_TEXT, 'open']);
  });

  for (const [what, found, file, state, mtime] of [
    ['cut short is put back', RULE_TEXT.slice(0, 20), RULE_TEXT, 'open', 10_001],
    ['done is marked, with its undo', FIXED, FIXED, 'fixed', 1],
    ['never begun is dropped', RULE_TEXT, RULE_TEXT, 'open', 1],
    ['whose file a later edit shortened is left as edited', RULE_TEXT.slice(0, 20), RULE_TEXT.slice(0, 20), 'open', 10_002],
  ] as const) {
    test(`left by a dead chat, a write ${what} at the next look`, async ($, on) => {
      const { w, backup } = await flagged($, on);
      w.put(backup, RULE_TEXT);
      w.put(REAL, found);
      w.mtimes.set(REAL, mtime);
      w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
      await start($);
      const [one] = w.entries();
      expect([w.files.get(REAL), one!.state, one!.pending]).toEqual([file, state, undefined]);
    });
  }

  const halfDone = (w: ReturnType<typeof world>) => w.screen.map((line) => (JSON.parse(line) as { text: string }).text).filter((text) => text.includes('half done'));

  for (const [what, lost, file, state] of [
    ['are gone, the write never begun', 'gone', RULE_TEXT, 'open'],
    ['are gone, the write done', 'gone', FIXED, 'fixed'],
    ['are not text, the file edited', 'garbled', '# Another text\n', 'open'],
  ] as const) {
    test(`a half-done write whose saved bytes ${what} closes by what the file holds`, async ($, on) => {
      const { w, backup } = await flagged($, on);
      w.put(backup, RULE_TEXT);
      if (lost === 'gone') w.files.delete(backup); else w.fault.garbled = backup;
      w.put(REAL, file);
      w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
      await start($);
      const [one] = w.entries();
      expect([w.files.get(REAL), one!.state, one!.pending]).toEqual([file, state, undefined]);
      expect(halfDone(w).map((text) => text.startsWith(`fix-your-prompt-files: a change to ${REAL} was left half done and ${backup} does not give its earlier bytes; the entry is closed by what the file holds now; check that file, it may be cut short: `))).toEqual([true]);
    });
  }

  test('a half-done write whose prompt file is gone is dropped, and its saved bytes stay', async ($, on) => {
    const { w, backup } = await flagged($, on);
    w.put(backup, RULE_TEXT);
    w.files.delete(REAL);
    w.change(() => ({ pending: { what: 'write', written: WRITTEN, at: AT, when: 1 } }));
    await start($);
    expect([w.entries()[0]!.pending, w.files.get(backup)]).toEqual([undefined, RULE_TEXT]);
  });

  test('a half-done write whose saved bytes are gone is left while it may still be under way', async ($, on) => {
    const { w } = await flagged($, on);
    const pending = { what: 'write', written: WRITTEN, at: AT, when: 1_800_000_000_000 };
    w.change(() => ({ pending }));
    await start($);
    expect(w.entries()[0]!.pending).toEqual(pending);
  });

  for (const [what, broken, says] of [
    ['saved bytes', 'backup', (backup: string) => `its earlier bytes at ${backup} cannot be read: fix-your-prompt-files: $.fs.read: ${backup} failed: EACCES`],
    ['prompt file', 'file', (backup: string) => `its earlier bytes are saved at ${backup}: fix-your-prompt-files: $.fs.read: ${REAL} failed: EACCES`],
  ] as const) {
    test(`a half-done write whose ${what} cannot be read stays, and names no copy it has not read`, async ($, on) => {
      const { w, backup } = await flagged($, on);
      w.put(backup, RULE_TEXT);
      w.fault.unreadable = broken === 'backup' ? backup : REAL;
      const pending = { what: 'write', written: WRITTEN, at: AT, when: 1 };
      w.change(() => ({ pending }));
      await start($);
      expect(w.entries()[0]!.pending).toEqual(pending);
      expect(halfDone(w)).toEqual([`fix-your-prompt-files: a change to ${REAL} was left half done and cannot be checked; ${says(backup)}`]);
    });
  }

  test('a long closed entry leaves with its saved original', async ($, on) => {
    const { w, entry, backup } = await flagged($, on);
    w.put(backup, RULE_TEXT);
    w.change(() => ({ state: 'gone', last: 1 }));
    await start($);
    expect([w.files.has(entry), w.files.has(backup)]).toEqual([false, false]);
  });
});

describe('the list stays true', () => {
  test('a fix whose old words are back is open again; one rewritten says so', async ($, on) => {
    const { w, id } = await flagged($, on, { surfaces: [] });
    w.change(() => ({ state: 'fixed', written: WRITTEN }));
    w.put(REAL, FIXED.replace('says otherwise', 'says so'));
    await listText($);
    expect([w.entries()[0]!.state, w.entries()[0]!.moved]).toEqual(['fixed', true]);
    w.put(REAL, RULE_TEXT);
    expect(await listText($)).toContain('Two prompts disagree · met');
    expect([w.entries()[0]!.id, w.entries()[0]!.state, w.entries()[0]!.written]).toEqual([id, 'open', undefined]);
  });

  test('an entry that cannot be read is counted and takes no notice down', async ($, on) => {
    const { w, entry } = await flagged($, on);
    w.put(entry, '{');
    await reflect($, IDEAS.slice(0, 1));
    expect((await look($)).buttons).toEqual(NOTICE);
    await press($, 'list');
    expect((await look($, 'Pane')).text).toContain('1 list entry could not be read');
  });

  test('with no screen too, an unreadable entry is counted, never read as none', async ($, on) => {
    const w = world(on, { surfaces: [] });
    await start($);
    w.put(`${LIST}/bad.json`, JSON.stringify({ version: 1, id: 'bad', state: 'fixed' }));
    expect(await listText($)).toBe('1 list entry could not be read; the plugin log names it.');
    expect((await look($, 'Pane')).text).toContain('1 list entry could not be read');
  });

  test('one entry that cannot be saved stops none of the others', async ($, on) => {
    const { w, entry } = await flagged($, on);
    w.put(REAL, '# Notes\n');
    w.fault.write = (path) => (path === entry ? 'deny' : undefined);
    await reflect($, IDEAS.slice(0, 1));
    expect(w.entries().length).toBe(2);
    expect((await look($)).buttons).toEqual(NOTICE);
  });

  test('undo refuses a record that points at another kind of file', async ($, on) => {
    const { w, id } = await flagged($, on);
    w.put('/w/run.sh', FIXED);
    w.change(() => ({ state: 'fixed', written: { ...WRITTEN, real: '/w/run.sh' } }));
    await press($, 'list');
    await press($, `fold/${id}`, 'Pane');
    await press($, `undo/${id}`, 'Pane');
    expect(w.files.get('/w/run.sh')).toBe(FIXED);
    expect((await look($, 'Pane')).text).toContain('not a text file of prompts');
  });
});

test('a file named outright is kept though misquoted, and no other loaded file takes its place', async ($, on) => {
  const w = world(on);
  w.put('/w/rules/other.md', 'Reports are JSON.\n');
  await start($);
  await $.prompt.context({ blocks: [], instructionFiles: [{ path: RULE, kind: 'project', content: RULE_TEXT }, { path: '/w/rules/other.md', kind: 'project', content: 'Reports are JSON.\n' }] } as never);
  await flag($, { dropped_order: 'Reports are JSON.', fix_dropped: { old: 'are JSON', new: 'are CSV' } });
  expect(w.entries()[0]!.sides.ignored!.path).toBe(RULE);
  const band = await look($);
  expect(band.text).toContain('its words were not found in rules/reports.md');
  expect(band.buttons).toEqual(['hand/ignored', 'write/followed', 'dismiss', 'list']);
});

test('a loaded file that only quotes an order with no file is not where it comes from', async ($, on) => {
  const w = world(on), note = 'Do NOT Write report files.', excepting = '/w/rules/exception.md', stating = '/w/rules/notes.md';
  w.put(excepting, `A named output file is written: the note "${note}" covers only files nobody asked for.\n`);
  w.put(stating, `Never say “hello”. ${note}\n`);
  await start($);
  const load = (path: string) => ({ path, kind: 'project', content: w.files.get(path)! });
  const report = () => flag($, { dropped_source: 'system prompt', dropped_order: 'Write report files.', fix_dropped: { old: 'Write report files.', new: 'Write the files a brief asks for.' } });
  await $.prompt.context({ blocks: [], instructionFiles: [load(excepting)] } as never);
  await report();
  expect(w.entries().map((entry) => entry.sides.ignored!.path ?? 'no file')).toEqual(['no file']);
  await $.prompt.context({ blocks: [], instructionFiles: [load(stating)] } as never);
  await report();
  expect(w.entries().map((entry) => entry.sides.ignored!.path ?? 'no file').sort()).toEqual([stating, 'no file']);
});

test('two differing installs of a plugin leave nothing to write', async ($, on) => {
  const w = world(on);
  w.put('/home-test/.claude/plugins/installed_plugins.json', JSON.stringify({ plugins: { 'acme@shop': [{ scope: 'user', installPath: '/p/1' }, { scope: 'project', installPath: '/p/2', projectPath: '/w' }] } }));
  w.put('/p/1/commands/review.md', 'Write the list as plain text.\n');
  await start($);
  await flag($, { followed_source: '/acme:review' });
  const band = await look($);
  expect(band.text).toContain('two installs of the acme plugin differ');
  expect(band.buttons).toEqual(['write/ignored', 'hand/followed', 'dismiss', 'list']);
});

for (const [what, result] of [['failed', { result: 'boom', isError: true }], ['refused', { deny: 'not allowed' }]] as const) {
  test(`what the main chat is owed rides a ${what} call, its error whole`, async ($, on) => {
    const w = world(on, { surfaces: [] });
    await start($);
    await flag($, { agentId: 'agent-1' });
    w.fault.call = result;
    const out = await $.tool.call({ tool: 'Bash', tool_use_id: 't', command: 'ls' } as never) as { context?: string[]; deny?: string; result?: string };
    const told = out.deny ?? (out.context ?? []).join('\n');
    expect(told).toContain('**Prompt conflict:**');
    expect('deny' in result ? out.deny!.startsWith('not allowed\n\n') : out.result).toBe('deny' in result ? true : 'boom');
  });
}

test('quiet lines give their key to the top one alone', async ($, on) => {
  world(on);
  await start($);
  for (const [call, old] of [['q1', 'the list'], ['q2', 'plain text']] as const) await reflect($, [{ ...IDEAS[0], change: call, old }]);
  const quiet = await look($);
  expect(quiet.buttons).toEqual(['open', 'hush', 'open', 'hush']);
  expect(quiet.keys).toEqual(['q']);
});

test('a list directory that is not whole is never used', async ($, on) => {
  const w = world(on, { env: { FIX_YOUR_PROMPT_FILES_LIST_DIR: 'mine' } });
  await start($);
  await flag($);
  expect([...w.files.keys()].filter((path) => path.endsWith('.json')).map((path) => path.split('/').slice(0, -1).join('/'))).toEqual([LIST]);
  expect(w.screen.filter((line) => line.includes('refused')).map((line) => line.includes(`the list directory is refused, ${LIST} is used instead: FIX_YOUR_PROMPT_FILES_LIST_DIR \\\"mine\\\" is not an absolute path`))).toEqual([true]);
});
