import { describe, expect, it } from 'vitest';
import { isPluginCopy, isScratch, pathText, pluginsInstalled, promptFileCandidates } from '../plugins/fix-your-prompt-files/src/prompt-files';

const places = { cwd: '/w/app', home: '/h', config: '/h/.claude', plugins: [{ name: 'acme', dir: '/p/acme' }], loaded: ['/h/.claude/rules/deep/style.md'] };

describe('the files a name can mean, the likeliest among them', () => {
  it.each([
    ['/w/app/CLAUDE.md', '/w/app/CLAUDE.md'],
    ['~/.claude/rules/x.md', '/h/.claude/rules/x.md'],
    ['.claude/commands/speedup.md', '/w/app/.claude/commands/speedup.md'],
    ['/speedup', '/w/app/.claude/commands/speedup.md'],
    ['speedup (command)', '/w/app/.claude/commands/speedup.md'],
    ['the /speedup command (~/x/speedup.md)', '/h/x/speedup.md'],
    ['CLAUDE.md', '/w/app/CLAUDE.md'],
    ['/acme:review', '/p/acme/commands/review.md'],
    ['/db:migrate', '/w/app/.claude/commands/db/migrate.md'],
  ])('%s', (source, first) => { expect(promptFileCandidates(source, places).files[0]).toBe(first); });

  it.each([
    ['/speedup', '/w/.claude/commands/speedup.md'],
    ['/speedup', '/h/.claude/skills/speedup/SKILL.md'],
    ['style.md', '/h/.claude/rules/deep/style.md'],
    ['CLAUDE.md', '/h/.claude/CLAUDE.md'],
    ['system prompt', '/h/.claude/rules/deep/style.md'],
  ])('%s can also mean %s', (source, path) => {
    const { files, fallback } = promptFileCandidates(source, places);
    expect([...files, ...fallback]).toContain(path);
  });

  it.each([
    ['a path is that file or none', '/w/rules/a.md', { isPath: true, files: ['/w/rules/a.md'], fallback: [] }],
    ['a path with dots is one path', '../rules/x.md', { isPath: true, files: ['/w/rules/x.md'], fallback: [] }],
    ['the global file', 'global CLAUDE.md', { isPath: false, files: ['/h/.claude/CLAUDE.md'], fallback: ['/h/.claude/rules/deep/style.md'] }],
    ['the project file', 'project CLAUDE.md', { isPath: false, files: ['/w/app/CLAUDE.md', '/w/app/.claude/CLAUDE.md', '/w/CLAUDE.md', '/w/.claude/CLAUDE.md', '/CLAUDE.md', '/.claude/CLAUDE.md'], fallback: [] }],
    ['two scopes at once', 'user or project CLAUDE.md', { isPath: false, files: [], fallback: [] }],
  ])('%s', (_name, source, expected) => { expect(promptFileCandidates(source, places)).toEqual(expected); });
});

it('reads the installed plugins off their record', () => {
  expect(pluginsInstalled('{"version":2,"plugins":{"acme@shop":[{"installPath":"/p/acme"}],"odd@shop":[{}]}}', '/w/app')).toEqual([{ name: 'acme', dir: '/p/acme' }]);
  expect(pluginsInstalled('null', '/w/app')).toEqual([]);
});
const user = { scope: 'user', installPath: '/p/1' }, project = (projectPath: string) => ({ scope: 'project', installPath: '/p/2', projectPath });
it.each([
  ['another project\'s install is not this chat\'s', [user, project('/w/other')], [{ name: 'acme', dir: '/p/1' }]],
  ['a folder whose name only starts like this one', [user, project('/w/ap')], [{ name: 'acme', dir: '/p/1' }]],
  ['two that can both be loaded are doubtful', [user, project('/w')], [{ name: 'acme', dir: '/p/1', isDoubtful: true }, { name: 'acme', dir: '/p/2', isDoubtful: true }]],
  ['the same folder twice is one', [user, { ...project('/w/app'), installPath: '/p/1' }], [{ name: 'acme', dir: '/p/1' }]],
])('%s', (_name, installs, expected) => { expect(pluginsInstalled(JSON.stringify({ plugins: { 'acme@shop': installs } }), '/w/app')).toEqual(expected); });
it.each([['/h/.claude/plugins/cache/shop/acme/1.0.0/a.md', true], ['/w/plugins/a.md', false]])('%s is a plugin copy: %s', (path, expected) => { expect(isPluginCopy(path)).toBe(expected); });
it.each([['/w/app/a/b.md', 'a/b.md'], ['/h/x.md', '~/x.md'], ['/w/apple/x.md', '/w/apple/x.md']])('%s is shown as %s', (path, shown) => { expect(pathText(path, places)).toBe(shown); });
const checkout = { cwd: '/w', loaded: ['/tmp/kept/CLAUDE.md'] };
it.each<[string, string, Parameters<typeof isScratch>[1], string | undefined, boolean]>([
  ['a file in /tmp', '/tmp/x/brief.md', checkout, undefined, true],
  ['one reached through dots', '/w/../tmp/brief.md', checkout, undefined, true],
  ['a folder whose name only starts so', '/tmpfiles/brief.md', checkout, undefined, false],
  ['a project file', '/w/CLAUDE.md', checkout, undefined, false],
  ['a file the chat loaded by itself', '/tmp/kept/CLAUDE.md', checkout, undefined, false],
  ['one loaded under a path with dots', '/tmp/kept/CLAUDE.md', { cwd: '/w', loaded: ['/tmp/x/../kept/CLAUDE.md'] }, undefined, false],
  ['a project that stands in /tmp', '/tmp/p/a.md', { cwd: '/tmp/p', loaded: [] }, undefined, false],
  ['a file beside that project', '/tmp/q/a.md', { cwd: '/tmp/p', loaded: [] }, undefined, true],
  ["the machine's own folder", '/scratch/a.md', checkout, '/scratch/', true],
  ['no folder of its own', '/scratch/a.md', checkout, '', false],
  ['a name with no file', 'the release command', checkout, undefined, false],
])('a throwaway file: %s', (_name, source, at, temporary, expected) => { expect(isScratch(source, at, temporary)).toBe(expected); });
