import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VERSION } from '../plugins/fix-your-prompt-files/src/version';

describe('version', () => {
  it('matches the manifest and package.json', () => {
    const manifest = JSON.parse(readFileSync(new URL('../plugins/fix-your-prompt-files/.claude-plugin/plugin.json', import.meta.url).pathname, 'utf8')) as { version: string };
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url).pathname, 'utf8')) as { version: string };
    expect([VERSION, pkg.version]).toEqual([manifest.version, manifest.version]);
  });
});
