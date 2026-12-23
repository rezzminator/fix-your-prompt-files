import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe as suite, expect, it } from 'vitest';

// libexec/doctor run by the real /bin/sh against fixture log folders; every line is held to the contract grammar.
const PLUGIN_ROOT = resolve(__dirname, '../plugins/fix-your-prompt-files');
const DOCTOR = join(PLUGIN_ROOT, 'libexec/doctor');
const SINCE = '2026-11-30T12:00:00Z';
const GRAMMAR = /^(ok|WARN|FAIL) [a-z0-9][a-z0-9.-]*: .+$/;

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) { spawnSync('chmod', ['-R', 'u+rwx', root]); rmSync(root, { recursive: true, force: true }); } });

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'fix-your-prompt-files-doctor-'));
  roots.push(root);
  const home = join(root, 'home');
  mkdirSync(home);
  return { root, home, dir: join(root, 'fix-your-prompt-files') };
}

function doctor(env: Record<string, string>, args: string[] = ['--since', SINCE]) {
  // pfm kills a doctor at 30 s; this bound turns a blocked doctor into a failed test.
  const out = spawnSync('/bin/sh', [DOCTOR, ...args], { cwd: PLUGIN_ROOT, encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin', CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT, ...env } });
  const lines = out.stdout.split('\n').filter((line) => line !== '');
  for (const line of lines) expect(line, `${DOCTOR} printed a line outside the grammar`).toMatch(GRAMMAR);
  return { code: out.status, lines, stderr: out.stderr };
}

const row = (ts: string, event: string, msg: string) => `${JSON.stringify({ ts, plugin: 'fix-your-prompt-files', level: 'x', event, msg, where: 'w' })}\n`;
// A pid that just exited: node itself, since /bin/true is missing on macOS.
const deadPid = () => {
  const { pid, error } = spawnSync(process.execPath, ['-e', '']);
  if (error || !pid) throw new Error(`could not spawn ${process.execPath} for a dead pid: ${error}`);
  return pid;
};
const iso = (epoch: number) => new Date(epoch * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
const tail = (home: string) => [
  'ok runtime: /bin/sh runs the log writer',
  `ok list-dir: ${home}/.local/state/fix-your-prompt-files/list not yet made: the first entry makes it (the default; the listDir option, if set, moves it)`,
];
suite('libexec/doctor', () => {
  it('prints one ok line per base check for an empty log folder', () => {
    const { root, home, dir } = fixture();
    mkdirSync(dir);
    expect(doctor({ PLUGIN_LOG_DIR: root, HOME: home })).toEqual({ code: 0, stderr: '', lines: [
      `ok log-dir: ${dir} writable`,
      'ok errors: no errors.jsonl yet',
      'ok warnings: no warnings.jsonl yet',
      `ok lock: no lock held in ${dir}`,
      'ok log-size: 0 level files, each under 80 % of the 20 MiB cap',
      ...tail(home),
    ] });
  });

  it('groups the rows since --since by event, FAIL or WARN from the table, unlisted warnings summed', () => {
    const { root, home, dir } = fixture();
    mkdirSync(dir);
    writeFileSync(join(dir, 'errors.jsonl'),
      row('2026-11-29T23:00:00.000Z', 'plugin-log-rows-dropped', 'before since') +
      row('2026-11-30T12:00:00.500Z', 'plugin-log-rows-dropped', 'first') +
      row('2026-12-01T08:00:00.000Z', 'unlisted-error', 'odd') +
      row('2026-12-01T08:30:00.000Z', 'write-failed', 'writing /w/a.md failed') +
      'not json at all\n');
    writeFileSync(join(dir, 'errors.jsonl.1'), row('2026-12-01T09:30:00.000Z', 'plugin-log-rows-dropped', '3 unwritten rows were dropped\npast the hold'));
    writeFileSync(join(dir, 'warnings.jsonl'),
      row('2026-12-01T10:56:11.123Z', 'draw-failed', 'drawing failed: EACCES') +
      row('2026-12-01T10:57:00.000Z', 'tools-late', 'tools came late') +
      row('2026-12-01T10:00:00.000Z', 'unlisted-warning', 'x') + row('2026-12-01T10:00:01.000Z', 'unlisted-warning', 'y'));
    expect(doctor({ PLUGIN_LOG_DIR: `${root}/`, HOME: home }).lines.slice(1, 8)).toEqual([
      `FAIL errors: 2 plugin-log-rows-dropped rows since ${SINCE}, last 2026-12-01T09:30:00Z: 3 unwritten rows were dropped past the hold — fix: make the plugin log folder writable and clear a stale lock`,
      `WARN errors: 1 unlisted-error rows since ${SINCE}, last 2026-12-01T08:00:00Z: odd`,
      `FAIL errors: 1 write-failed rows since ${SINCE}, last 2026-12-01T08:30:00Z: writing /w/a.md failed — fix: check the named file against its {id}.backup in the list folder`,
      `WARN errors: 1 rows without a readable ts in ${dir}/errors.jsonl ${dir}/errors.jsonl.1`,
      `WARN warnings: 1 draw-failed rows since ${SINCE}, last 2026-12-01T10:56:11Z: drawing failed: EACCES — fix: read the named cause; /reload-plugins draws again`,
      `WARN warnings: 1 tools-late rows since ${SINCE}, last 2026-12-01T10:57:00Z: tools came late — fix: nothing to repair if the tools now work; else /reload-plugins`,
      `ok warnings: 2 other warning rows since ${SINCE}`,
    ]);
  });

  it('flags a file lock of a dead pid, a live directory lock past 60 s and a dead writer leftover; passes a fresh live lock', () => {
    const { root, home, dir } = fixture();
    mkdirSync(dir);
    // The doctor's clock stands still: a lock's age is the test's number, however long a run takes.
    const now = 1_790_000_000;
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'date'), `#!/bin/sh\necho ${now}\n`, { mode: 0o755 });
    const env = { PLUGIN_LOG_DIR: root, HOME: home, PATH: `${bin}:/usr/bin:/bin` };
    const dead = deadPid();
    writeFileSync(join(dir, '.lock'), `${dead} ${now - 5} b1 done\n`);
    writeFileSync(join(dir, `.lock.dead.${dead}`), `${dead} ${now - 5} b0\n`);
    expect(doctor(env).lines.filter((line) => line.includes(' lock: '))).toEqual([
      `WARN lock: ${dir}/.lock held by dead pid ${dead} since ${iso(now - 5)} — fix: rm -f ${dir}/.lock`,
      `WARN lock: ${dir}/.lock.dead.${dead} is left by dead writer ${dead} — fix: rm -rf ${dir}/.lock.dead.${dead}`,
    ]);
    rmSync(join(dir, '.lock')); rmSync(join(dir, `.lock.dead.${dead}`));
    mkdirSync(join(dir, '.lock'));
    writeFileSync(join(dir, '.lock', 'pid'), `${process.pid} ${now - 61}\n`);
    expect(doctor(env).lines.filter((line) => line.includes(' lock: '))).toEqual([
      `WARN lock: ${dir}/.lock held by live pid ${process.pid} since ${iso(now - 61)}, over 60 s — fix: rm -rf ${dir}/.lock once pid ${process.pid} has exited`,
    ]);
    writeFileSync(join(dir, '.lock', 'pid'), `${process.pid} ${now - 60}\n`);
    expect(doctor(env).lines.filter((line) => line.includes(' lock: '))).toEqual([
      `ok lock: ${dir}/.lock held by live pid ${process.pid} since ${iso(now - 60)}`,
    ]);
  });

  it('reads no lock token through a FIFO: a pid entry that is no regular file is flagged, and the doctor goes on', () => {
    const { root, home, dir } = fixture();
    mkdirSync(join(dir, '.lock'), { recursive: true });
    expect(spawnSync('mkfifo', [join(dir, '.lock', 'pid')]).status).toBe(0);
    const out = doctor({ PLUGIN_LOG_DIR: root, HOME: home });
    expect([out.code, out.lines.filter((line) => line.includes(' lock: '))]).toEqual([0, [
      `WARN lock: could not read ${dir}/.lock/pid: not a readable file — fix: rm -rf ${dir}/.lock`,
    ]]);
  });

  it('turns a warning awk writes on stderr while scanning into a WARN line of its own, the grammar kept', () => {
    const { root, home, dir } = fixture();
    mkdirSync(dir);
    writeFileSync(join(dir, 'errors.jsonl'), row('2026-12-01T10:00:00.000Z', 'hook-error', 'x'));
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const awk = spawnSync('/bin/sh', ['-c', 'command -v awk'], { encoding: 'utf8' }).stdout.trim();
    writeFileSync(join(bin, 'awk'), `#!/bin/sh\necho 'awk: warning: odd escape' >&2\nexec ${awk} "$@"\n`, { mode: 0o755 });
    expect(doctor({ PLUGIN_LOG_DIR: root, HOME: home, PATH: `${bin}:${process.env.PATH ?? '/usr/bin:/bin'}` }).lines.filter((line) => line.includes(' errors: '))).toEqual([
      `WARN errors: 1 hook-error rows since ${SINCE}, last 2026-12-01T10:00:00Z: x`,
      `WARN errors: awk warned while reading ${dir}/errors.jsonl: awk: warning: odd escape`,
    ]);
  });

  it('says each check over the log folder could not look when no PLUGIN_LOG_DIR and no HOME resolve one', () => {
    const shared = (lines: string[]) => lines.filter((line) => /^\S+ (log-dir|errors|warnings|lock|log-size): /.test(line));
    const blind = 'could not look: no PLUGIN_LOG_DIR and no HOME, so no log folder';
    expect(shared(doctor({}).lines)).toEqual([
      'FAIL log-dir: no PLUGIN_LOG_DIR and no HOME: the plugin has no log folder — fix: set PLUGIN_LOG_DIR or HOME for Claude Code',
      `WARN errors: ${blind}`,
      `WARN warnings: ${blind}`,
      `WARN lock: ${blind}`,
      `WARN log-size: ${blind}`,
    ]);
    const f = fixture();
    mkdirSync(f.dir, 0o300);
    const unread = `could not look: ${f.dir} is not readable and searchable`;
    expect(shared(doctor({ PLUGIN_LOG_DIR: f.root, HOME: f.home }).lines)).toEqual([
      `FAIL log-dir: ${f.dir} is not readable and searchable: no row is written — fix: chmod u+rwx ${f.dir}`,
      `WARN errors: ${unread}`,
      `WARN warnings: ${unread}`,
      `WARN lock: ${unread}`,
      `WARN log-size: ${unread}`,
    ]);
  });

  it.each([
    ['an absent log folder', (f: ReturnType<typeof fixture>) => ({ PLUGIN_LOG_DIR: f.root, HOME: f.home }), (f: ReturnType<typeof fixture>) => `ok log-dir: ${f.dir} absent: no rows yet`],
    ['no PLUGIN_LOG_DIR and no HOME', () => ({}), () => 'FAIL log-dir: no PLUGIN_LOG_DIR and no HOME: the plugin has no log folder — fix: set PLUGIN_LOG_DIR or HOME for Claude Code'],
    ['the HOME fallback', (f: ReturnType<typeof fixture>) => ({ HOME: f.home }), (f: ReturnType<typeof fixture>) => `ok log-dir: ${f.home}/.local/state/fix-your-prompt-files/logs absent: no rows yet`],
    ['a log folder it cannot write', (f: ReturnType<typeof fixture>) => { mkdirSync(f.dir, 0o500); return { PLUGIN_LOG_DIR: f.root, HOME: f.home }; }, (f: ReturnType<typeof fixture>) => `FAIL log-dir: ${f.dir} is not writable: no row is written — fix: chmod u+w ${f.dir}`],
  ])('reports %s', (_, env, first) => {
    const f = fixture();
    const out = doctor(env(f));
    expect([out.code, out.lines[0]]).toEqual([0, first(f)]);
  });

  const listLines = (env: Record<string, string>) => doctor(env).lines.filter((l) => /^\S+ list-(var|dir): /.test(l));
  const VAR = 'FIX_YOUR_PROMPT_FILES_LIST_DIR';
  const DEFAULT = '.local/state/fix-your-prompt-files/list';
  const REFUSED = `is not an absolute path: the default folder is used — fix: set ${VAR} to an absolute path or one starting with ~, or unset it`;

  it.each([
    ['unset', undefined, []],
    ['blank', '  ', []],
    ['relative', 'mine', [`WARN list-var: ${VAR} mine ${REFUSED}`]],
    ['the root alone', '/', [`WARN list-var: ${VAR} / ${REFUSED}`]],
    ['another user\'s ~', '~bob/x', [`WARN list-var: ${VAR} ~bob/x ${REFUSED}`]],
  ])('checks the list variable: %s falls to the default folder', (_name, value, first) => {
    const { root, home } = fixture();
    mkdirSync(join(home, DEFAULT), { recursive: true });
    const from = first.length === 0 ? 'the default; the listDir option, if set, moves it' : `the default, since ${VAR} is refused`;
    expect(listLines({ PLUGIN_LOG_DIR: root, HOME: home, ...(value === undefined ? {} : { [VAR]: value }) })).toEqual([...first, `ok list-dir: ${home}/${DEFAULT} usable (${from})`]);
  });

  it('checks the folder the variable names, a leading ~ the home: usable, not yet made, no folder, not writable', () => {
    const { root, home } = fixture();
    const env = (value: string) => ({ PLUGIN_LOG_DIR: root, HOME: `${home}/`, [VAR]: value });
    const from = VAR;
    expect(listLines(env(' ~/mine/ '))).toEqual([`ok list-dir: ${home}/mine not yet made: the first entry makes it (${from})`]);
    mkdirSync(join(home, 'mine'));
    expect(listLines(env(join(home, 'mine')))).toEqual([`ok list-dir: ${home}/mine usable (${from})`]);
    writeFileSync(join(home, 'file'), '');
    expect(listLines(env('~/file'))).toEqual([`FAIL list-dir: ${home}/file is not a folder: no entry is kept (${from}) — fix: move it aside or name another folder`]);
    expect(listLines(env('~/file/under'))).toEqual([`FAIL list-dir: ${home}/file/under cannot be made under ${home}/file (${from}) — fix: make ${home}/file a writable folder or name another one`]);
    chmodSync(join(home, 'mine'), 0o500);
    expect(listLines(env('~/mine'))).toEqual([`FAIL list-dir: ${home}/mine is not readable, writable and searchable: no entry is kept (${from}) — fix: chmod u+rwx ${home}/mine`]);
    expect(listLines(env('~/mine/under'))).toEqual([`FAIL list-dir: ${home}/mine/under cannot be made under ${home}/mine (${from}) — fix: make ${home}/mine a writable folder or name another one`]);
  });

  it('fails the list folder when no home resolves one, and takes USERPROFILE where HOME is unset', () => {
    const { root, home } = fixture();
    expect(listLines({ PLUGIN_LOG_DIR: root })).toEqual(['FAIL list-dir: no home folder to keep the list under — fix: set HOME for Claude Code, or FIX_YOUR_PROMPT_FILES_LIST_DIR to an absolute path']);
    expect(listLines({ PLUGIN_LOG_DIR: root, USERPROFILE: home })[0]).toBe(`ok list-dir: ${home}/${DEFAULT} not yet made: the first entry makes it (the default; the listDir option, if set, moves it)`);
  });

  it.each([
    [['--bogus'], 'doctor: unknown argument: --bogus'],
    [['--since'], 'doctor: --since needs a value'],
    [['--since', 'yesterday'], 'doctor: --since yesterday is not RFC3339 UTC'],
  ])('exits 2 with the cause on stderr for %j', (args, cause) => {
    const { root, home } = fixture();
    const out = doctor({ PLUGIN_LOG_DIR: root, HOME: home }, args);
    expect([out.code, out.lines, out.stderr.split('\n')[0]]).toEqual([2, [], cause]);
  });

  it('reads two full 20 MiB level files to the end and flags their size, a full debug ring not', () => {
    const { root, home, dir } = fixture();
    mkdirSync(dir);
    const line = row('2026-12-01T10:00:00.000Z', 'frame-failed', `request failed: ${'x'.repeat(300)}`);
    const full = line.repeat(Math.floor(20_000_000 / line.length));
    writeFileSync(join(dir, 'errors.jsonl'), full);
    writeFileSync(join(dir, 'errors.jsonl.1'), full);
    writeFileSync(join(dir, 'debug.jsonl'), full);
    const out = doctor({ PLUGIN_LOG_DIR: root, HOME: home });
    const rows = 2 * Math.floor(20_000_000 / line.length);
    expect(out.lines.filter((l) => / (errors|log-size): /.test(l))).toEqual([
      `WARN errors: ${rows} frame-failed rows since ${SINCE}, last 2026-12-01T10:00:00Z: request failed: ${'x'.repeat(184)}`,
      `WARN log-size: ${dir}/errors.jsonl is 19 MiB, over 80 % of the 20 MiB cap — fix: lower the row rate of its busiest event`,
    ]);
  });
});

