import type { On } from 'claude-code';
import { describe, expect, mock, test, type Engine } from 'claude-code/testing';

// Run with `claude plugin test plugins/fix-your-prompt-files`: `on` here sits beneath the plugin and stands for the engine.

const FLAG = 'mcp__fix-your-prompt-files__flag', IMPROVE = 'mcp__fix-your-prompt-files__improve';
const LIST = '/home-test/.local/state/fix-your-prompt-files/list';
const RULE = '/w/rules/reports.md', COMMAND = '/w/.claude/commands/size-report.md', REAL = '/store/reports.md';
const RULE_TEXT = '# Notes\n\nEvery report is a Markdown file.\n', COMMAND_TEXT = 'Write the list as plain text.\n';
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const;

const CALL = {
  followed_source: '/size-report', followed_order: 'Write the list as plain text.', dropped_source: RULE, dropped_order: 'Every report is a Markdown file.', why: 'You typed it.',
  fix_dropped: { old: 'a Markdown file.', new: 'a Markdown file, unless a command says otherwise.' }, fix_followed: { old: 'as plain text', new: 'as Markdown' },
};
const FIXED = RULE_TEXT.replace('a Markdown file.', 'a Markdown file, unless a command says otherwise.');
const SCREEN = { text: "On the user's screen. Go on with the work, and open your final reply with one line: **Prompt conflict:** the two prompts, what each orders, the one you followed." };

/** Files in memory, `RULE` a symbolic link to `REAL`; `surfaces` empty is a run with no screen. */
function world(on: On, how: { surfaces?: readonly string[]; env?: Record<string, string>; failing?: string } = {}) {
  mock.env(on, { HOME: '/home-test', ...how.env });
  mock.clock(on, { now: 1_800_000_000_000 });
  const files = new Map<string, string>([[REAL, RULE_TEXT], [COMMAND, COMMAND_TEXT]]), versions = new Map<string, number>(), links = new Map([[RULE, REAL]]);
  const real = (path: string) => links.get(path) ?? path, missing = (path: string) => ({ deny: `${path} failed: ENOENT` }) as never;
  const version = (path: string) => versions.get(path) ?? 1, tools: string[] = [], notes: string[] = [], opened: unknown[] = [], prompts: unknown[] = [], writes: string[] = [];
  let failures = how.failing === undefined ? 0 : 1;
  on('fs.read', async (_$, e) => { const text = files.get(real(e.path)); if (text === undefined) return missing(e.path); return { value: (e as { as?: string }).as === 'bytes' ? { base64: (new TextEncoder().encode(text) as Uint8Array & { toBase64: () => string }).toBase64() } : text } as never; });
  on('fs.stat', async (_$, e) => { const path = real(e.path); if (!files.has(path)) return missing(e.path); return { value: { kind: 'file', size: files.get(path)!.length, mtimeMs: 0, isLink: path !== e.path, version: version(path), ...((e as { resolve?: boolean }).resolve === true ? { realPath: path } : {}) } } as never; });
  on('fs.list', async (_$, e) => { const inside = [...files.keys()].filter((path) => path.startsWith(`${e.path}/`)); if (inside.length === 0) return missing(e.path); return { value: inside.map((path) => ({ name: path.slice(e.path.length + 1), kind: 'file', size: 1, mtimeMs: 0, isLink: false })) } as never; });
  on('fs.write', async (_$, e) => {
    const { path, text, base64, ifVersion } = e as unknown as { path: string; text?: string; base64?: string; ifVersion?: number }, bytes = base64 ?? (e as unknown as { data?: { base64?: string } }).data?.base64;
    if (links.has(path)) return { deny: 'a conditional write follows no link' } as never;
    if (ifVersion !== undefined && ifVersion !== version(path)) return { value: { isSet: false, version: version(path) } } as never;
    files.set(path, bytes === undefined ? text ?? '' : new TextDecoder().decode((Uint8Array as unknown as { fromBase64: (b: string) => Uint8Array }).fromBase64(bytes)));
    versions.set(path, version(path) + 1);
    if (!path.startsWith(LIST)) writes.push(path);
    return { value: ifVersion === undefined ? undefined : { isSet: true, version: version(path) } } as never;
  });
  on('fs.remove', async (_$, e) => { files.delete(e.path); return { value: undefined } as never; });
  on('process.run', async () => ({ value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never);
  on('session.id', async () => ({ value: 'sess-1' }) as never);
  on('session.surfaces', async () => ({ value: how.surfaces ?? ['terminal'] }) as never);
  on('session.start', async (_$, e) => ({ cwd: e.cwd }));
  on('session.end', async (_$, e) => ({ sessionId: e.sessionId }));
  on('turn.start', async (_$, e) => ({ turnId: e.turnId }));
  on('agent.list', async () => ({ value: [{ id: 'agent-1', type: 'Explore', description: 'x', status: 'running' }] }) as never);
  on('tool.register', async (_$, e) => { if (e.name === how.failing && failures > 0) { failures -= 1; return { deny: 'not now' } as never; } tools.push(e.name); return { value: { tool: `mcp__fix-your-prompt-files__${e.name}` } } as never; });
  on('tool.call', async () => ({ result: 'output' }) as never);
  on('command.register', async (_$, e) => ({ value: { command: e.name } }) as never);
  on('prompt.submit', async (_$, e) => { prompts.push(e.context); return { text: e.text }; });
  on('prompt.context', async (_$, e) => ({ blocks: e.blocks }));
  on('ui.notify', async (_$, e) => { notes.push(e.text); return { value: { isSent: true, channel: 'x' } } as never; });
  on('ui.open', async (_$, e) => { opened.push(e.id); return { value: { isPlaced: true } } as never; });
  on('ui.log', async () => ({ value: undefined }) as never);
  on('ui.invalidate', async () => ({ value: undefined }) as never);
  on('ui.render', async ($, e) => { const { Box } = $.ui.resolve(e); return <Box />; });
  const entries = () => [...files].filter(([path]) => path.startsWith(LIST)).map(([, text]) => JSON.parse(text) as { id: string; state: string; times: number; isSeen: boolean; agent?: string; sides: Record<string, { path?: string }> });
  return { files, tools, notes, opened, prompts, writes, entries };
}

const start = ($: Engine) => $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true });
let calls = 0;
const flag = ($: Engine, over: Record<string, unknown> = {}) => $.tool.run({ tool: FLAG, tool_use_id: `call-${calls += 1}`, ...CALL, ...over } as never) as Promise<{ text?: string }>;
const site = (component: 'AbovePrompt' | 'Pane', surface: string) => ({
  plugin: 'fix-your-prompt-files', component, requestId: component === 'Pane' ? 'prompt-files' : 'band', surface,
  props: component === 'Pane' ? { title: 'Prompt files', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } : { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 195, scroll: { offset: 0, bodyRows: 20 }, view: {} },
});

type Drawn = { type?: string; props?: Record<string, unknown>; children?: unknown[] };
/** A drawing as its texts and its buttons' keys. */
function seen(tree: unknown): { text: string; buttons: string[]; kinds: Set<string> } {
  const out = { text: '', buttons: [] as string[], kinds: new Set<string>() };
  const walk = (node: unknown): void => {
    if (typeof node === 'string') { out.text += node; return; }
    if (typeof node !== 'object' || node === null) return;
    const el = node as Drawn;
    if (el.type !== undefined) out.kinds.add(el.type);
    if (el.type === 'Button') out.buttons.push(String(el.props?.key).replace(/\/[a-z0-9]+-[a-z0-9]+/, ''));
    for (const child of el.children ?? []) walk(child);
  };
  walk(tree);
  return out;
}
async function look($: Engine, component: 'AbovePrompt' | 'Pane' = 'AbovePrompt', surface = 'terminal') {
  const ui = await $.ui.mount(site(component, surface) as never), out = seen(await ui.drawn());
  await ui.unmount();
  return out;
}
async function press($: Engine, key: string, component: 'AbovePrompt' | 'Pane' = 'AbovePrompt'): Promise<void> {
  const ui = await $.ui.mount(site(component, 'terminal') as never);
  await ui.drawn();
  await $.ui.press({ plugin: 'fix-your-prompt-files', key });
  await ui.unmount();
}
const HUGE = ['write/followed', 'write/ignored', 'dismiss', 'list'];

describe('a conflict', () => {
  test('is huge with a fix for each side, on every surface, and names the files', async ($, on) => {
    const w = world(on);
    await start($);
    expect(w.tools).toEqual(['flag', 'improve']);
    expect((await flag($)).text).toBe(SCREEN.text);
    for (const surface of SURFACES) {
      const band = await look($, 'AbovePrompt', surface);
      expect(band.buttons).toEqual(HUGE);
      expect(band.kinds.has('Client')).toBe(surface === 'terminal');
      for (const part of ['.claude/commands/size-report.md:1', 'rules/reports.md:3', '“Write the list as plain text.”', '“Every report is a Markdown file.”', 'You typed it.']) expect(band.text).toContain(part);
    }
    expect(w.notes).toEqual(['Two prompts order opposite things. Followed .claude/commands/size-report.md, ignored rules/reports.md.']);
    expect(w.entries().map((entry) => [entry.sides.followed!.path, entry.sides.ignored!.path])).toEqual([[COMMAND, RULE]]);
  });

  test('stands still once its headline has arrived', async ($, on) => {
    world(on);
    await start($);
    await flag($);
    const ui = await $.ui.mount(site('AbovePrompt', 'terminal') as never) as unknown as { drawn: () => Promise<unknown>; advance: (ms: number) => Promise<void>; unmount: () => Promise<void> };
    expect(seen(await ui.drawn()).kinds.has('Client')).toBe(true);
    await ui.advance(855);
    expect(seen(await ui.drawn()).kinds.has('Client')).toBe(true);
    await ui.advance(45);
    const still = seen(await ui.drawn());
    expect(still.kinds.has('Client')).toBe(false);
    expect(still.text).toContain('▀▀▀▀▀');
    expect(still.buttons).toEqual(HUGE);
    await ui.unmount();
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
    expect(quiet.text).toBe(' PROMPT ▚ CONFLICT  again: size-report.md won over reports.md  clear ');
    expect(w.entries().map((entry) => entry.times)).toEqual([2]);
    await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } } as never);
    expect((await look($)).buttons).toEqual([]);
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
    expect(band.buttons).toEqual(HUGE);
    expect(band.text).toContain('met by the Explore agent');
    expect(w.entries().map((entry) => entry.agent)).toEqual(['Explore']);
  });

  test('with a prompt no file holds says so and offers the words instead', async ($, on) => {
    world(on);
    await start($);
    await flag($, { dropped_source: 'system prompt', dropped_order: 'An order of its own.', fix_dropped: { old: 'of its own', new: 'of ours' } });
    const band = await look($);
    expect(band.buttons).toEqual(['write/followed', 'copy/ignored', 'dismiss', 'list']);
    expect(band.text).toContain('cannot write it: no file found for “system prompt”');
  });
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
    const mended = await look($);
    expect(mended.buttons).toEqual(['dismiss', 'undo', 'list']);
    expect(mended.text).toContain('rules/reports.md:3');
    await $.prompt.submit({ text: 'go on', wait: false, origin: { kind: 'composer' } } as never);
    expect(w.prompts).toEqual([['The user changed a prompt you have loaded, /w/rules/reports.md: “a Markdown file.” now reads “a Markdown file, unless a command says otherwise.”. Follow the file as it now reads.']]);
    await press($, `undo/${id}`);
    expect([w.files.get(REAL), w.entries()[0]!.state]).toEqual([RULE_TEXT, 'open']);
    expect((await look($)).buttons).toEqual(HUGE);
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

test('better words are a quiet line and an entry the list opens, never huge', async ($, on) => {
  const w = world(on);
  await start($);
  const out = await $.tool.run({ tool: IMPROVE, tool_use_id: 'call-i', source: '/size-report', cost: 'It named no order.', old: 'the list', new: 'the sorted list' } as never) as { text?: string };
  expect(out.text).toBe('Kept for the user. Name it in one line of your final reply.');
  const quiet = await look($);
  expect(quiet.buttons).toEqual(['open', 'hush']);
  await press($, `open/${w.entries()[0]!.id}`);
  expect(w.opened).toEqual(['prompt-files']);
  for (const surface of SURFACES) expect((await look($, 'Pane', surface)).buttons).toEqual(['fold', 'write/wording']);
});

describe('what the model is told', () => {
  const call = ($: Engine, tool: string, agentId?: string) => $.tool.call({ tool, tool_use_id: 't', command: 'ls', ...(agentId === undefined ? {} : { agentId }) } as never) as Promise<{ context?: string[] }>;
  test('the look line stands beside each request\'s first result, once for each agent, and the first message is left alone', async ($, on) => {
    world(on);
    await start($);
    const context = await $.prompt.context({ blocks: [{ name: 'currentDate', text: 'x' }], instructionFiles: [] } as never) as { blocks: unknown };
    expect(context.blocks).toEqual([{ name: 'currentDate', text: 'x' }]);
    const told = async (agentId?: string) => ((await call($, 'Bash', agentId)).context ?? []).map((line) => line.split(':')[0]);
    expect([await told(), await told(), await told('agent-1'), await told('agent-1')]).toEqual([['Before you write anything'], [], ['Before you write anything'], []]);
    await $.prompt.submit({ text: 'next', wait: false, origin: { kind: 'composer' } } as never);
    expect(await told()).toEqual(['Before you write anything']);
  });

  test('with no screen the list keeps the entry, and a sub-agent\'s conflict is told to the main chat', async ($, on) => {
    const w = world(on, { surfaces: [] });
    await start($);
    expect((await flag($, { agentId: 'agent-1' })).text).toBe(SCREEN.text.replace('screen', 'list'));
    expect([w.entries().length, w.notes]).toEqual([1, []]);
    const [owed] = (await call($, 'Agent')).context!;
    expect(owed).toBe('The Explore agent met two loaded prompts that order opposite things: it followed /w/.claude/commands/size-report.md (“Write the list as plain text.”) and not /w/rules/reports.md (“Every report is a Markdown file.”). Open your final reply with one line saying so, starting **Prompt conflict:**');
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
  expect(w.tools).toEqual(['flag', 'improve']);
});

test('the list directory is the one asked for', async ($, on) => {
  const w = world(on, { env: { FIX_YOUR_PROMPT_FILES_LIST_DIR: '~/mine' } });
  await start($);
  await flag($);
  expect([...w.files.keys()].filter((path) => path.startsWith('/home-test/')).map((path) => path.split('/').slice(0, -1).join('/'))).toEqual(['/home-test/mine']);
});
