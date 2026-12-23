import { describe, expect, it } from 'vitest';
import { isPluginCopy, pathText, pluginsInstalled, promptFileCandidates } from '../plugins/fix-your-prompt-files/src/prompt-files';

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
  ])('%s', (source, first) => { expect(promptFileCandidates(source, places)[0]).toBe(first); });

  it.each([
    ['/speedup', '/w/.claude/commands/speedup.md'],
    ['/speedup', '/h/.claude/skills/speedup/SKILL.md'],
    ['style.md', '/h/.claude/rules/deep/style.md'],
    ['CLAUDE.md', '/h/.claude/CLAUDE.md'],
    ['system prompt', '/h/.claude/rules/deep/style.md'],
  ])('%s can also mean %s', (source, path) => { expect(promptFileCandidates(source, places)).toContain(path); });
});

it('reads the installed plugins off their record', () => {
  expect(pluginsInstalled('{"version":2,"plugins":{"acme@shop":[{"installPath":"/p/acme"}],"odd@shop":[{}]}}')).toEqual([{ name: 'acme', dir: '/p/acme' }]);
  expect(pluginsInstalled('null')).toEqual([]);
});
it.each([['/h/.claude/plugins/cache/shop/acme/1.0.0/a.md', true], ['/w/plugins/a.md', false]])('%s is a plugin copy: %s', (path, expected) => { expect(isPluginCopy(path)).toBe(expected); });
it.each([['/w/app/a/b.md', 'a/b.md'], ['/h/x.md', '~/x.md'], ['/w/apple/x.md', '/w/apple/x.md']])('%s is shown as %s', (path, shown) => { expect(pathText(path, places)).toBe(shown); });
