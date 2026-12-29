// What file a prompt's name means. The model names a command ("/speedup"), a skill, a rule or a path: this lists the
// files that name can mean, nearest first; the caller takes the first that holds the quoted words.

export type PromptPlaces = {
  cwd: string;
  home?: string;
  /** The configuration directory: CLAUDE_CONFIG_DIR, or ~/.claude. */
  config?: string;
  /** The plugin installs this chat can have loaded. */
  plugins: readonly PromptPlugin[];
  /** Files this session is known to have loaded. */
  loaded: readonly string[];
};
export type PromptPlugin = { name: string; dir: string; /** Another install of the same name differs. */ isDoubtful?: true };

/** The files a source can mean. A path means those files or none; a name may also mean a loaded file, but only one that
 * holds the whole quoted order (`fallback`). */
export type PromptCandidates = { isPath: boolean; files: string[]; fallback: string[] };

const join = (dir: string, rest: string): string => `${dir.replace(/\/+$/, '')}/${rest}`;

/** `cwd` and every folder above it, nearest first. */
export function foldersUp(cwd: string): string[] {
  const parts = cwd.split('/').filter((part) => part !== ''), out: string[] = [];
  for (let n = parts.length; n >= 0; n -= 1) out.push(`/${parts.slice(0, n).join('/')}`);
  return out;
}

/** An absolute path without `.`, `..` and doubled slashes. */
function plainPath(path: string): string {
  if (!path.startsWith('/')) return path;
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '' && part !== '.') out.push(part);
  }
  return `/${out.join('/')}`;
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

/** The scope a description asks for: the project's file, or the person's own. */
function scopesIn(source: string): Set<'user' | 'project'> {
  const found = new Set<'user' | 'project'>();
  for (const word of source.toLowerCase().split(/\s+/)) {
    const scope = /^\(?(user|global|project)(?:-level|-scope|-wide)?(?:'s|’s)?[),.:]?$/.exec(word)?.[1];
    if (scope !== undefined) found.add(scope === 'project' ? 'project' : 'user');
  }
  return found;
}

/** Every file `source` can mean, likeliest first, none twice. */
export function promptFileCandidates(source: string, places: PromptPlaces): PromptCandidates {
  const text = source.trim().replace(/^["'`]+|["'`]+$/g, ''), out: string[] = [];
  const whole = pathOf(text, places);
  if (whole !== undefined) out.push(whole);
  for (const found of pathsIn(text)) {
    const path = found.replace(/\.+$/, '');
    if (PROMPT_PATH.test(path)) out.push(pathOf(path, places) ?? join(places.cwd, path));
  }
  if (out.length > 0) return { isPath: true, files: [...new Set(out.map(plainPath))], fallback: [] };
  const scopes = scopesIn(text);
  // Both asked for at once tells nothing apart.
  if (scopes.size > 1) return { isPath: false, files: [], fallback: [] };
  const isUser = scopes.has('user'), isProject = scopes.has('project');
  const isOwn = (path: string): boolean => places.config !== undefined && path.startsWith(`${places.config}/`);
  const isWanted = (path: string): boolean => (isUser ? isOwn(path) : !isProject || !isOwn(path));
  const roots = isUser ? [] : foldersUp(places.cwd), config = isProject ? undefined : places.config;
  for (const name of namesIn(text)) {
    const bare = name.replace(/\.md$/i, ''), nested = bare.replaceAll(':', '/');
    if (/^CLAUDE(\.local)?$/i.test(bare)) {
      for (const root of roots) out.push(...[join(root, `${bare}.md`), join(root, `.claude/${bare}.md`)].filter(isWanted));
      if (config !== undefined) out.push(join(config, 'CLAUDE.md'));
      continue;
    }
    const [plugin, ...rest] = bare.split(':');
    for (const owner of places.plugins) {
      if (owner.name === plugin && rest.length > 0) out.push(...kindsOf(owner.dir, rest.join('/')));
    }
    for (const root of roots) out.push(...kindsOf(join(root, '.claude'), nested).filter(isWanted));
    if (config !== undefined) out.push(...kindsOf(config, nested));
    for (const owner of places.plugins) if (rest.length === 0 && scopes.size === 0) out.push(...kindsOf(owner.dir, bare));
    out.push(...places.loaded.filter((path) => path.split('/').at(-1)!.replace(/\.md$/i, '') === bare && isWanted(path)));
  }
  return { isPath: false, files: [...new Set(out.map(plainPath))], fallback: [...new Set(places.loaded.filter(isWanted))] };
}

const PROMPT_PATH = /\.(md|mdc|markdown|txt)$/i;

const kindsOf = (dir: string, name: string): string[] => [`commands/${name}.md`, `skills/${name}/SKILL.md`, `agents/${name}.md`, `rules/${name}.md`].map((rest) => join(dir, rest));

type Install = { installPath?: unknown; scope?: unknown; projectPath?: unknown } | null;

/** The installs this chat can have loaded, off the configuration directory's own record: a project's or a local one only
 * inside its project. Two of one name in different folders are both doubtful. Empty when the record has another shape. */
export function pluginsInstalled(record: string, cwd: string): PromptPlugin[] {
  const parsed = JSON.parse(record) as { plugins?: Record<string, unknown> } | null, dirs = new Map<string, Set<string>>();
  for (const [key, installs] of Object.entries(parsed?.plugins ?? {})) {
    for (const install of (Array.isArray(installs) ? installs : [installs]) as Install[]) {
      const dir = install?.installPath, root = install?.projectPath;
      const isHere = (install?.scope !== 'project' && install?.scope !== 'local') || (typeof root === 'string' && `${cwd}/`.startsWith(`${root.replace(/\/+$/, '')}/`));
      if (typeof dir !== 'string' || !isHere) continue;
      const name = key.split('@')[0]!;
      dirs.set(name, (dirs.get(name) ?? new Set()).add(dir));
    }
  }
  return [...dirs].flatMap(([name, found]) => [...found].map((dir): PromptPlugin => ({ name, dir, ...(found.size > 1 ? { isDoubtful: true as const } : {}) })));
}

/** The folders a machine empties by itself. */
const TEMPORARY = ['/tmp', '/private/tmp', '/var/tmp', '/private/var/tmp', '/var/folders', '/private/var/folders'];

/** Whether the file is a throwaway one: in a temporary folder, and neither in the project worked in nor a file the chat
 * loaded by itself. `temporary` is the machine's own such folder. */
export function isScratch(source: string, places: Pick<PromptPlaces, 'cwd' | 'loaded'>, temporary?: string): boolean {
  const path = plainPath(source.trim()), isIn = (dir: string): boolean => path.startsWith(`${plainPath(dir)}/`);
  return [...TEMPORARY, ...(temporary?.startsWith('/') === true ? [temporary] : [])].some(isIn) && !isIn(places.cwd) && !places.loaded.some((one) => plainPath(one) === path);
}

/** Whether the file belongs to an installed plugin, whose next update writes over it. */
export const isPluginCopy = (path: string): boolean => path.includes('/plugins/cache/');

/** The path as a person writes it: under the working folder relative, under home with a tilde. */
export function pathText(path: string, places: { cwd?: string; home?: string }): string {
  if (places.cwd !== undefined && places.cwd !== '/' && places.cwd !== places.home && path.startsWith(`${places.cwd}/`)) return path.slice(places.cwd.length + 1);
  return places.home !== undefined && path.startsWith(`${places.home}/`) ? `~/${path.slice(places.home.length + 1)}` : path;
}
