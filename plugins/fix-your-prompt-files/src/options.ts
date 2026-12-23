// The plugin's one option, `listDir`: where the list is kept. The variable FIX_YOUR_PROMPT_FILES_LIST_DIR beats the
// option, the option beats the default; a value unset or blank is absent; a value that is not an absolute path (a leading
// ~ is the home) is named in `errors` and the default applies.

export const ENV = { listDir: 'FIX_YOUR_PROMPT_FILES_LIST_DIR' } as const;
export const DEFAULT_LIST_DIR = '~/.local/state/fix-your-prompt-files/list';

/** `listDir` is undefined when not even the default is absolute: there is no home. */
export type Options = { listDir: string | undefined; errors: string[] };

export function resolveOptions(options: Readonly<Record<string, unknown>>, env: Readonly<Record<string, string | undefined>> = {}, home?: string): Options {
  const whole = (value: string): string | undefined => {
    const path = value.trim().replace(/^~(?=\/|$)/, home ?? '~').replace(/\/+$/, '');
    return /^(\/|[A-Za-z]:)/.test(path) ? path : undefined;
  };
  const set = env[ENV.listDir];
  const fromEnv = set !== undefined && set.trim() !== '';
  const raw: unknown = fromEnv ? set : options.listDir;
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return { listDir: whole(DEFAULT_LIST_DIR), errors: [] };
  const listDir = typeof raw === 'string' ? whole(raw) : undefined;
  if (listDir !== undefined) return { listDir, errors: [] };
  return { listDir: whole(DEFAULT_LIST_DIR), errors: [`${fromEnv ? ENV.listDir : 'option listDir'} ${JSON.stringify(raw)} is not an absolute path`] };
}
