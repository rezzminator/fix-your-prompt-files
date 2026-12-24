import { describe, expect, it } from 'vitest';
import { resolveOptions } from '../plugins/fix-your-prompt-files/src/options';

const VAR = 'FIX_YOUR_PROMPT_FILES_LIST_DIR';
const DEFAULT = '/h/.local/state/fix-your-prompt-files/list';

describe('the list directory: variable > option > default', () => {
  it.each([
    ['nothing set', {}, {}, DEFAULT, []],
    ['the option', { listDir: '/o' }, {}, '/o', []],
    ['the variable beats the option', { listDir: '/o' }, { [VAR]: '/v' }, '/v', []],
    ['a blank variable is unset', { listDir: '/o' }, { [VAR]: '  ' }, '/o', []],
    ['an empty variable is unset', { listDir: '/o' }, { [VAR]: '' }, '/o', []],
    ['a blank option is unset', { listDir: ' ' }, {}, DEFAULT, []],
    ['a leading ~, spaces and a trailing slash', {}, { [VAR]: ' ~/mine/ ' }, '/h/mine', []],
    ['a drive letter', {}, { [VAR]: 'C:/list' }, 'C:/list', []],
    ['a relative variable: the default, not the option', { listDir: '/o' }, { [VAR]: 'mine' }, DEFAULT, [`${VAR} "mine" is not an absolute path`]],
    ['a ~name is not the home', {}, { [VAR]: '~bob/x' }, DEFAULT, [`${VAR} "~bob/x" is not an absolute path`]],
    ['the root alone', {}, { [VAR]: '/' }, DEFAULT, [`${VAR} "/" is not an absolute path`]],
    ['a relative option', { listDir: 'mine' }, {}, DEFAULT, ['option listDir "mine" is not an absolute path']],
    ['an option that is no text', { listDir: 5 }, {}, DEFAULT, ['option listDir 5 is not an absolute path']],
  ])('%s', (_name, options, env, listDir, errors) => { expect(resolveOptions(options, env, '/h')).toEqual({ listDir, errors }); });

  it('has no directory without a home, and takes a whole one', () => {
    expect(resolveOptions({}, {})).toEqual({ listDir: undefined, errors: [] });
    expect(resolveOptions({}, { [VAR]: '/v' })).toEqual({ listDir: '/v', errors: [] });
  });
});
