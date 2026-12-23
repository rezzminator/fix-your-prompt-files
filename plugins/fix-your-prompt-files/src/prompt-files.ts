// What file a prompt's name means. The model names a command ("/speedup"), a skill, a rule or a path: this lists the
// files that name can mean, nearest first; the caller takes the first that holds the quoted words.

export type PromptPlaces = {
  cwd: string;
  home?: string;
  /** The configuration directory: CLAUDE_CONFIG_DIR, or ~/.claude. */
  config?: string;
  /** Installed plugins: name, and the folder each is in. */
  plugins: readonly { name: string; dir: string }[];
  /** Files this session is known to have loaded. */
  loaded: readonly string[];
};

const join = (dir: string, rest: string): string => `${dir.replace(/\/+$/, '')}/${rest}`;

/** `cwd` and every folder above it, nearest first. */
export function foldersUp(cwd: string): string[] {
  const parts = cwd.split('/').filter((part) => part !== ''), out: string[] = [];
  for (let n = parts.length; n >= 0; n -= 1) out.push(`/${parts.slice(0, n).join('/')}`);
  return out;
}

function pathOf(source: string, places: PromptPlaces): string | undefined {
  if (source.startsWith('~/')) return places.home === undefined ? undefined : join(places.home, source.slice(2));
  return source.startsWith('/') && source.indexOf('/', 1) > 0 ? source : undefined;
}

/** The paths standing inside a longer description: `the /speedup command (~/.claude/commands/speedup.md)`. */
const pathsIn = (source: string): string[] => source.match(/(?:~|\.{1,2})?\/?[\w@.+-]+(?:\/[\w@.+-]+)+/g) ?? [];

/** The bare names in a description: `/speedup`, `acme:review`, `style.md`; the words around a name are not one. */
function namesIn(source: string): string[] {
  const words = (source.match(/\/?[\w-]+(?:[:.][\w-]+)*/g) ?? []).map((word) => word.replace(/^\//, ''));
  const plain = new Set(['the', 'a', 'my', 'your', 'project', 'user', 'global', 'command', 'skill', 'rule', 'rules', 'agent', 'subagent', 'definition', 'file', 'prompt', 'system', 'memory', 'slash', 'plugin', 'in', 'of', 'from', 'for']);
  return [...new Set(words.filter((word) => !plain.has(word.toLowerCase())))].slice(0, 4);
}

/** Every file `source` can mean, likeliest first, none twice. */
export function promptFileCandidates(source: string, places: PromptPlaces): string[] {
  const text = source.trim().replace(/^["'`]+|["'`]+$/g, ''), out: string[] = [];
  const whole = pathOf(text, places);
  if (whole !== undefined) out.push(whole);
  const paths = pathsIn(text);
  for (const path of paths) out.push(pathOf(path, places) ?? join(places.cwd, path.replace(/^\.\//, '')));
  const roots = foldersUp(places.cwd);
  for (const name of whole !== undefined ? [] : namesIn(text)) {
    const bare = name.replace(/\.md$/i, ''), nested = bare.replaceAll(':', '/');
    if (/^CLAUDE(\.local)?$/i.test(bare)) {
      for (const root of roots) out.push(join(root, `${bare}.md`), join(root, `.claude/${bare}.md`));
      if (places.config !== undefined) out.push(join(places.config, 'CLAUDE.md'));
      continue;
    }
    const [plugin, ...rest] = bare.split(':');
    for (const owner of places.plugins) {
      if (owner.name === plugin && rest.length > 0) out.push(...kindsOf(owner.dir, rest.join('/')));
    }
    for (const root of roots) out.push(...kindsOf(join(root, '.claude'), nested));
    if (places.config !== undefined) out.push(...kindsOf(places.config, nested));
    for (const owner of places.plugins) if (rest.length === 0) out.push(...kindsOf(owner.dir, bare));
    out.push(...places.loaded.filter((path) => path.split('/').at(-1)!.replace(/\.md$/i, '') === bare));
  }
  return [...new Set([...out, ...places.loaded])];
}

const kindsOf = (dir: string, name: string): string[] => [`commands/${name}.md`, `skills/${name}/SKILL.md`, `agents/${name}.md`, `rules/${name}.md`].map((rest) => join(dir, rest));

/** The installed plugins, off the configuration directory's own record; empty when the record has another shape. */
export function pluginsInstalled(record: string): { name: string; dir: string }[] {
  const parsed = JSON.parse(record) as { plugins?: Record<string, unknown> } | null, out: { name: string; dir: string }[] = [];
  for (const [key, installs] of Object.entries(parsed?.plugins ?? {})) {
    for (const install of Array.isArray(installs) ? installs : [installs]) {
      const dir = (install as { installPath?: unknown } | null)?.installPath;
      if (typeof dir === 'string') out.push({ name: key.split('@')[0]!, dir });
    }
  }
  return out;
}

/** Whether the file belongs to an installed plugin, whose next update writes over it. */
export const isPluginCopy = (path: string): boolean => path.includes('/plugins/cache/');

/** The path as a person writes it: under the working folder relative, under home with a tilde. */
export function pathText(path: string, places: { cwd?: string; home?: string }): string {
  if (places.cwd !== undefined && places.cwd !== '/' && places.cwd !== places.home && path.startsWith(`${places.cwd}/`)) return path.slice(places.cwd.length + 1);
  return places.home !== undefined && path.startsWith(`${places.home}/`) ? `~/${path.slice(places.home.length + 1)}` : path;
}
