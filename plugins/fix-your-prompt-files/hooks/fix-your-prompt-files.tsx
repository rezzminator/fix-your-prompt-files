import { atom, read, update } from 'claude-code';
import type { EngineInterface, Register, RenderElement } from 'claude-code';
import type { PromptCall, PromptCheck, PromptEntry, PromptQuiet, PromptSide, PromptSideName } from '../contract';
import { autoUpdateStart, type AutoUpdateIo } from '../src/auto-update';
import { changeCheck, pressApply, pressHand, type PressAsk, type Report } from '../src/apply';
import { entriesSorted, entryAgain, entryMet, entryNew, holdsQuote, SIDE_NAMES, statesQuote, type PromptFinding } from '../src/entries';
import { cardRows, ideaRows, listParts, listText, quietRows, quietText, seenParts } from '../src/list';
import { ENV, resolveOptions } from '../src/options';
import { isPress, pressKey, type Press, type Row, type Span } from '../src/node';
import { endFlush, levelRow, onScreen, pluginLogDir, PluginLogQueue, type FlushResult, type PluginLogIo, type PluginLogLevel } from '../src/plugin-log';
import { checkKey, drawnKeys, fixLabel, KEYS, letterPress, listKeyKept, noticeKeys, noticeOf, undoPress } from '../src/notice';
import { isScratch, pathText, pluginsInstalled, promptFileCandidates, type PromptPlaces, type PromptPlugin } from '../src/prompt-files';
import { entryChange, entryRead, isMissing, message, type Files } from '../src/store';
import { listSweep, promptText } from '../src/sweep';
import { agentIdeasLine, agentLine, changedLine, findingOf, FLAG_TOOL, flagAnswer, flagOf, handText, ideasOf, isOwnSide, isReflectStep, LOOK_LINE, lostAnswer, OWN_REFUSED, REFLECT_LINE, REFLECT_TOOL, reflectAnswer, TOOLS } from '../src/tools';
import { VERSION } from '../src/version';

// Thin adapter: what is said, measured and decided lives in src/. The model reports through two tools, a conflict as it meets one and a reflection on finished work; each finding becomes
// one JSON file in the list directory every chat on the machine shares, and shows here: a new conflict as the notice
// until it is dismissed, one met again after a dismiss and a reflection as one quiet line. A conflict's row of the transcript is one line,
// its two orders in it only where there was no screen for a notice. Nothing is written to a prompt file but by a
// press on the button that stands under the whole change; a change it cannot write is handed to Claude, by a press too.

const NAME = 'fix-your-prompt-files';
const PANE = 'prompt-files';
const PANE_TITLE = 'Prompt files';
const COMMAND = 'prompt-files';
/** Quiet lines on screen at once. */
const QUIET_MOST = 3;
const FALLBACK_COLUMNS = 100;
/** Under this many rows for the band the terminal is too short for an inline list. */
const SHORT_ROWS = 18;
/** The engine has laid new rows out, and moved the window over them, well before this. */
const SETTLE_MS = 150;

const ENTRIES = atom({ plugin: 'fix-your-prompt-files', key: 'entries' } as const, [] as PromptEntry[]);
const SHOWN = atom({ plugin: 'fix-your-prompt-files', key: 'shown' } as const, [] as string[]);
const QUIET = atom({ plugin: 'fix-your-prompt-files', key: 'quiet' } as const, [] as PromptQuiet[]);
const CHECKS = atom({ plugin: 'fix-your-prompt-files', key: 'checks' } as const, {} as Record<string, PromptCheck>);
const TURNED = atom({ plugin: 'fix-your-prompt-files', key: 'turned' } as const, null as { id: string; side: PromptSideName } | null);
const OPEN = atom({ plugin: 'fix-your-prompt-files', key: 'open' } as const, null as string | null);
const UNREAD = atom({ plugin: 'fix-your-prompt-files', key: 'unread' } as const, 0);
const SAID = atom({ plugin: 'fix-your-prompt-files', key: 'said' } as const, {} as Record<string, string>);
const CALLS = atom({ plugin: 'fix-your-prompt-files', key: 'calls' } as const, {} as Record<string, PromptCall>);

type Log = { queue: PluginLogQueue; session?: string };
type State = {
  listDir: string;
  home?: string;
  config?: string;
  cwd: string;
  /** The machine's own temporary folder. */
  temporary?: string;
  /** Rows the band above the prompt was last given. */
  bandRows: number;
  /** The buttons now drawn above the prompt, by letter: what `ctrl+x` and a letter presses. */
  keys: ReturnType<typeof drawnKeys>;
  /** Whether `ctrl+x l` opens the list with nothing drawn: this chat opened it, or met a conflict with a screen. */
  hasListKey: boolean;
  /** The tools not registered yet, in their fixed order, and whether a late try was spent on them. */
  toolsDue: readonly (typeof TOOLS)[number][];
  isRetried: boolean;
  /** Prompt files this session is known to have loaded. */
  loaded: Set<string>;
  /** The agents ('' for the main chat) whose request already carries the look line. */
  looked: Set<string>;
  /** Whether each loop's own list of tools holds a tool of the plugin, by `{tool} {agent}` (no agent for the main chat), as last answered. */
  offered: Map<string, boolean>;
  /** Each loop's piece of work: its tool results so far, whether the reflect line is due, whether it was reflected on. */
  steps: Map<string, { count: number; isDue: boolean; isDone: boolean }>;
  /** Entries handed over whose prompt the chat has not taken yet. */
  handing: Set<PromptEntry>;
  /** Lines the main chat is owed, sent with its next tool result or prompt. */
  owed: string[];
  /** Suggestions of sub-agents the main chat is still to be told, and the ids of those it was. */
  ideas: PromptEntry[];
  told: Set<string>;
  /** The rows of each listed change that a window of the list has shown, since it was last opened. */
  seen: Map<string, Set<number>>;
  /** The undo presses of the changes this chat wrote: each was on screen, all of it, before it was written. */
  wrote: Set<string>;
  /** The rows the list last drew, with what places them: the engine's window is known only over these. */
  drawn: string;
  /** Until when the engine may still be moving that window: a time, so a redraw that never comes leaves nothing waiting. */
  movingUntil: number;
  /** The list's reads and writes, one after another. */
  work: Promise<unknown>;
  logWork: Promise<void>;
  log?: Log;
  logFailed: boolean;
};

// ---- logging: the plugin log (src/plugin-log.ts), off the hook's path ------------------------------------------------

function pluginLogScreen($: EngineInterface, line: string): void {
  try { $.ui.log(line); }
  catch { /* The screen itself is unavailable; do not fail hook work. */ }
}

function pluginLogIo($: EngineInterface): PluginLogIo {
  return {
    run: async (argv, cwd) => {
      try { return await $.process.run(argv, cwd === undefined ? { timeoutMs: 15_000 } : { cwd, timeoutMs: 15_000 }); }
      catch (error) { throw new Error(`$.process.run failed: ${message(error)}`); }
    },
    read: (path) => $.fs.read(path),
    stat: (path) => $.fs.stat(path),
  };
}

async function flushQueue($: EngineInterface, queue: PluginLogQueue): Promise<FlushResult> {
  const result = await queue.flush(pluginLogIo($));
  if (result.screen !== undefined) pluginLogScreen($, result.screen);
  return result;
}

async function queuePluginLog(st: State, $: EngineInterface, level: PluginLogLevel, event: string, msg: string, where: string, detail?: Record<string, unknown>): Promise<void> {
  if (st.log === undefined) {
    let session: string | undefined;
    try { session = await $.session.id(); }
    catch (error) { $.ui.log(`${NAME}: plugin log session id unreadable: ${message(error)}`, { to: 'debug' }); }
    st.log = { queue: new PluginLogQueue(pluginLogDir(await $.env.get('PLUGIN_LOG_DIR'), await $.env.get('HOME'), NAME), NAME, VERSION), ...(session === undefined ? {} : { session }) };
  }
  const log = st.log;
  log.queue.add(levelRow({ plugin: NAME, version: VERSION, level, event, msg, where: `hooks/${NAME}.tsx#${where}`, ...(log.session === undefined ? {} : { session: log.session }), ...(detail === undefined ? {} : { detail }) }, await $.clock.now()));
  st.logFailed = false;
  void flushQueue($, log.queue);
}

function plog(st: State, $: EngineInterface, level: PluginLogLevel, event: string, msg: string, where: string, detail?: Record<string, unknown>): void {
  st.logWork = st.logWork.then(() => queuePluginLog(st, $, level, event, msg, where, detail)).catch((error: unknown) => {
    if (!st.logFailed) pluginLogScreen($, `${NAME}: plugin log initialization/row failed: ${message(error)}`);
    st.logFailed = true;
  });
}

/** A failure: its row, and its line on screen for an error row only. */
function fault(st: State, $: EngineInterface, level: PluginLogLevel, event: string, where: string, error: unknown, text: string): void {
  plog(st, $, level, event, text, where, { error: message(error) });
  try { $.ui.log(`${NAME}: ${text}: ${message(error)}`, onScreen(level) ? undefined : { to: 'debug' }); }
  catch { /* The screen itself is unavailable. */ }
}

// ---- the shared list -------------------------------------------------------------------------------------------------

/** Runs `step` after every list step before it, so two calls of one turn cannot lose each other's entry. */
function inTurn<T>(st: State, step: () => Promise<T>): Promise<T> {
  const run = st.work.then(step, step);
  st.work = run.catch(() => undefined);
  return run;
}

/** The engine's file system as src/ uses it. The sandbox has the base64 methods; the compiler's library does not name them yet. */
function filesOf($: EngineInterface): Files {
  const data = (bytes: string | Uint8Array) => (typeof bytes === 'string' ? bytes : { base64: (bytes as Uint8Array & { toBase64: () => string }).toBase64() });
  return {
    stat: (path, options) => (options === undefined ? $.fs.stat(path) : $.fs.stat(path, options)),
    list: (dir) => $.fs.list(dir),
    read: (path) => $.fs.read(path),
    readBytes: async (path) => (Uint8Array as unknown as { fromBase64: (text: string) => Uint8Array }).fromBase64((await $.fs.read(path, { as: 'bytes' })).base64),
    write: (path, bytes) => $.fs.write(path, data(bytes)),
    writeIf: async (path, bytes, version) => (await $.fs.write(path, data(bytes), { ifVersion: version })).isSet,
    remove: (path) => $.fs.remove(path),
    removeIf: async (path, version) => (await $.fs.remove(path, { ifVersion: version })).isDeleted,
  };
}

const reportTo = (st: State, $: EngineInterface, where: string): Report => (level, event, text, error) => {
  if (error === undefined && level === 'info') plog(st, $, level, event, text, where);
  else fault(st, $, level, event, where, error ?? text, text);
};

/** Puts one entry, as it now stands, in the list this chat shows. */
const entryShow = ($: EngineInterface, entry: PromptEntry): Promise<unknown> => update($, ENTRIES, (entries) => entriesSorted([entry, ...entries.filter((one) => one.id !== entry.id)]));

async function checksRefresh(st: State, $: EngineInterface, entry: PromptEntry): Promise<void> {
  const found: Record<string, PromptCheck> = {};
  for (const name of SIDE_NAMES) {
    const side = entry.sides[name];
    if (side === undefined) continue;
    const check = await changeCheck(filesOf($), side, pathOf(st));
    found[checkKey(entry.id, name)] = check.isReady ? { isReady: true, line: check.line, real: check.real } : { isReady: false, why: check.why };
  }
  await update($, CHECKS, (checks) => ({ ...checks, ...found }));
}

/** Reads the list afresh and shows it. `pressed` keeps its notice, so what a press on it came to can be read. */
async function listRead(st: State, $: EngineInterface, pressed?: string): Promise<PromptEntry[]> {
  const { entries, unread } = await listSweep(filesOf($), st.listDir, await read($, ENTRIES), await $.clock.now(), reportTo(st, $, 'listRead'));
  await update($, ENTRIES, () => entries);
  await update($, UNREAD, () => unread);
  const open = new Set(entries.filter((entry) => entry.state === 'open' || (entry.state === 'fixed' && entry.written !== undefined && entry.moved !== true) || entry.id === pressed).map((entry) => entry.id));
  await update($, SHOWN, (shown) => (shown.every((id) => open.has(id)) ? shown : shown.filter((id) => open.has(id))));
  return entries;
}

const say = ($: EngineInterface, id: string, text: string | undefined): Promise<unknown> => update($, SAID, ({ [id]: _, ...said }) => (text === undefined ? said : { ...said, [id]: text }));

const quietAdd = ($: EngineInterface, id: string, text: string): Promise<unknown> => update($, QUIET, (quiet) => [{ id, text }, ...quiet.filter((line) => line.id !== id)].slice(0, QUIET_MOST));

/** Registers the tools still due, one after the other: their order is part of what the prompt cache holds. */
async function toolsRegister(st: State, $: EngineInterface, where: string): Promise<void> {
  for (const tool of st.toolsDue) {
    try { await $.tool.register(tool); }
    catch (error) { fault(st, $, 'error', 'tool-register-failed', where, error, `registering the ${tool.name} tool failed`); return; }
    st.toolsDue = st.toolsDue.filter((due) => due !== tool);
  }
}

// ---- a finding ---------------------------------------------------------------------------------------------------------

async function promptPlaces(st: State, $: EngineInterface): Promise<PromptPlaces> {
  let plugins: PromptPlugin[] = [];
  if (st.config !== undefined) {
    try { plugins = pluginsInstalled(await $.fs.read(`${st.config}/plugins/installed_plugins.json`), st.cwd); }
    catch (error) { if (!isMissing(error)) fault(st, $, 'info', 'plugins-unread', 'promptPlaces', error, 'the installed plugins could not be read, their prompts are not looked up'); }
  }
  return { cwd: st.cwd, ...(st.home === undefined ? {} : { home: st.home }), ...(st.config === undefined ? {} : { config: st.config }), plugins, loaded: [...st.loaded] };
}

/** The side with its file. A path means that file or none. A name means the first file it can name that holds the quoted
 * order, then the old words; else a loaded file that states the whole order; else the first it can name. */
async function sideFound(st: State, $: EngineInterface, side: PromptSide, places: PromptPlaces): Promise<PromptSide> {
  const files = filesOf($), report = reportTo(st, $, 'sideFound'), { isPath, files: candidates, fallback } = promptFileCandidates(side.source, places);
  const look = async (path: string, holds = holdsQuote) => {
    const text = await promptText(files, path, report);
    return typeof text === 'string' ? { path, isQuoted: holds(text, side.order), isOldFound: holdsQuote(text, side.change.old) } : undefined;
  };
  let first: Awaited<ReturnType<typeof look>>, old: Awaited<ReturnType<typeof look>>, found: Awaited<ReturnType<typeof look>>;
  for (const path of candidates) {
    const one = await look(path);
    first ??= one;
    if (one?.isOldFound === true) old ??= one;
    if (one !== undefined && (isPath || one.isQuoted)) { found = one; break; }
  }
  if (found === undefined) found = old;
  for (const path of found === undefined ? fallback : []) {
    const one = await look(path, statesQuote);
    if (one?.isQuoted === true) { found = one; break; }
  }
  found ??= first;
  if (found === undefined) return side;
  let real: string | undefined;
  try { real = (await files.stat(found.path, { resolve: true })).realPath; }
  catch (error) { report('info', 'prompt-unresolved', `the prompt file ${found.path} could not be resolved`, error); }
  const doubtful = places.plugins.find((plugin) => plugin.isDoubtful === true && found.path.startsWith(`${plugin.dir}/`));
  return { ...side, ...found, ...(real === undefined ? {} : { real }), ...(doubtful === undefined ? {} : { blocked: `two installs of the ${doubtful.name} plugin differ, and which one this chat loaded cannot be told` }) };
}

async function agentType(st: State, $: EngineInterface, agentId: string): Promise<string> {
  try { return (await $.agent.list()).find((agent) => agent.id === agentId)?.type ?? 'sub'; }
  catch (error) { fault(st, $, 'info', 'agents-unread', 'agentType', error, 'the agent that met the conflict could not be named'); return 'sub'; }
}

/** Files a tool call's finding and shows it; resolves the entry and whether it was listed before. */
async function findingFile(st: State, $: EngineInterface, raw: PromptFinding, call: { id: string; agentId?: string; isInteractive: boolean; now: number; rank?: number }): Promise<{ entry: PromptEntry; isRepeat: boolean }> {
  const places = await promptPlaces(st, $), sides: PromptFinding['sides'] = {};
  for (const name of SIDE_NAMES) { const side = raw.sides[name]; if (side !== undefined) sides[name] = await sideFound(st, $, side, places); }
  const finding: PromptFinding = { ...raw, sides, ...(call.agentId === undefined ? {} : { agent: await agentType(st, $, call.agentId) }) };
  const { now, rank = 0 } = call, files = filesOf($), met = entryMet(await listRead(st, $), finding);
  let entry: PromptEntry | undefined;
  if (met !== undefined) {
    let isStillMet = false;
    // Applied to the entry as it stands: one closed meanwhile, or that cannot be read, is left and the finding gets its own.
    try {
      const stands = await entryChange(files, st.listDir, met.entry.id, (disk) => {
        isStillMet = disk !== undefined && entryMet([disk], finding) !== undefined;
        return isStillMet ? entryAgain(disk!, finding, now) : undefined;
      });
      if (isStillMet) entry = stands;
    } catch (error) { fault(st, $, 'warning', 'entry-unmet', 'findingFile', error, `the listed entry ${met.entry.id} could not be changed`); }
  }
  const isNew = entry === undefined;
  if (entry === undefined) {
    const made = entryNew(`${now.toString(36)}-${rank.toString().padStart(2, '0')}${Math.random().toString(36).slice(2, 8)}`, finding, now);
    await entryChange(files, st.listDir, made.id, (disk) => (disk === undefined ? made : undefined));
    entry = made;
  }
  await entryShow($, entry);
  await update($, CALLS, (calls) => {
    const filed = calls[call.id], { id } = entry!;
    return { ...calls, [call.id]: filed === undefined ? { id, hasScreen: call.isInteractive } : { ...filed, more: [...(filed.more ?? []), id] } };
  });
  await checksRefresh(st, $, entry);
  plog(st, $, 'info', isNew ? 'entry-new' : 'entry-again', `a ${entry.kind} was reported`, 'findingFile', { id: entry.id, kind: entry.kind, times: entry.times, agent: entry.agent, hasFiles: SIDE_NAMES.map((name) => entry.sides[name]?.path !== undefined || entry.sides[name] === undefined) });
  if (!call.isInteractive) return { entry, isRepeat: !isNew };
  // The transcript holds no orders: once the notice or the quiet line is gone, the list key is the way to them.
  if (entry.kind === 'conflict') st.hasListKey = true;
  if (entry.kind === 'conflict' && !entry.isSeen) {
    const { id } = entry;
    await update($, SHOWN, (shown) => (shown.includes(id) ? shown : [...shown, id]));
    if (isNew) {
      const path = (side: PromptSide | undefined) => (side?.path === undefined ? side?.source ?? '' : pathText(side.path, st));
      $.ui.notify(`Two prompts order opposite things. Followed ${path(entry.sides.followed)}, ignored ${path(entry.sides.ignored)}.`, { title: 'Two prompts disagree' }).catch((error: unknown) => fault(st, $, 'info', 'notify-failed', 'findingFile', error, 'the notification was not sent'));
    }
  } else if (entry.kind === 'conflict') await quietAdd($, entry.id, quietText(entry, !isNew && met?.isOther === true, pathOf(st)));
  return { entry, isRepeat: !isNew };
}

/** Files a reflection's suggestions, those about throwaway files left out; resolves what the model is told. */
async function reflectionFile(st: State, $: EngineInterface, ideas: readonly PromptFinding[], call: { id: string; agentId?: string; isInteractive: boolean }): Promise<string> {
  const now = await $.clock.now(), places = { cwd: st.cwd, loaded: [...st.loaded] }, kept: PromptEntry[] = [], scratch: string[] = [];
  for (const [rank, idea] of ideas.entries()) {
    const { source } = idea.sides.wording!;
    if (isScratch(source, places, st.temporary)) { scratch.push(source); continue; }
    const { entry } = await findingFile(st, $, idea, { ...call, now, rank });
    if (!kept.some((one) => one.id === entry.id)) kept.push(entry);
  }
  if (scratch.length > 0) plog(st, $, 'info', 'suggestion-refused', `${scratch.length} suggestion(s) about a throwaway file were not kept`, 'reflectionFile', { files: scratch });
  const [first] = kept;
  if (first !== undefined && call.isInteractive) await quietAdd($, first.id, quietText(first, false, pathOf(st), kept.length));
  if (call.agentId !== undefined) for (const entry of kept) if (!st.told.has(entry.id)) { st.told.add(entry.id); st.ideas.push(entry); }
  return reflectAnswer({ isKept: first !== undefined, isAgent: call.agentId !== undefined, scratch });
}

/** What the main chat is owed, taken: from here on it has been told. */
function owedTake(st: State): string[] {
  const ideas = st.ideas.splice(0);
  return [...st.owed.splice(0), ...(ideas.length === 0 ? [] : [agentIdeasLine(ideas)])];
}

/** Counts one tool result of a loop's work; true when the reflect line goes with it. */
function reflectDue(st: State, who: string, canCarry: boolean): boolean {
  const work = st.steps.get(who) ?? { count: 0, isDue: false, isDone: false };
  st.steps.set(who, work);
  work.count += 1;
  if (isReflectStep(work.count)) work.isDue = true;
  if (!work.isDue || work.isDone || !canCarry || !isOffered(st, REFLECT_TOOL, who)) return false;
  work.isDue = false;
  return true;
}

/** Whether a loop can call a tool of the plugin. A sub-agent never asked about (a fork keeps its parent's list) counts as one that cannot; the main chat as one that can. */
const isOffered = (st: State, tool: string, who: string): boolean => st.offered.get(`${tool} ${who}`) ?? who === '';

// ---- presses -------------------------------------------------------------------------------------------------------------

/** One press on a write or an undo button: the screen's own list is brought up to date first, then src/apply.ts acts. */
async function changePress(st: State, $: EngineInterface, press: Press & { does: 'write' | 'undo' }): Promise<void> {
  await listRead(st, $, press.id);
  const of = { id: press.id, ...(press.drawn === undefined ? {} : { drawn: press.drawn }), now: await $.clock.now(), shown: pathOf(st) };
  const ask: PressAsk = press.does === 'write' ? { ...of, what: 'write', side: press.side } : { ...of, what: 'undo' };
  const out = await pressApply(filesOf($), st.listDir, ask, reportTo(st, $, 'changePress'));
  if (out.entry !== undefined) {
    if (out.changed !== undefined && press.does === 'write') st.wrote.add(JSON.stringify(undoPress(out.entry)));
    await entryShow($, out.entry);
    await checksRefresh(st, $, out.entry);
  }
  if (out.changed !== undefined) {
    await update($, TURNED, () => null);
    st.owed.push(changedLine(out.changed.path, out.changed.before, out.changed.after));
    plog(st, $, 'info', press.does === 'write' ? 'change-written' : 'change-undone', 'the person pressed: a prompt file was changed', 'changePress', { id: press.id });
  }
  await say($, press.id, out.said);
}

/** Hands one side's change to Claude: closed on the list first, then submitted to this chat. */
async function handPress(st: State, $: EngineInterface, press: Press & { does: 'hand' }): Promise<void> {
  const { id, side } = press;
  // Read afresh first, as a write press is: a half-done write is settled before the entry is judged.
  await listRead(st, $, id);
  const out = await pressHand(filesOf($), st.listDir, { what: 'write', id, side, ...(press.drawn === undefined ? {} : { drawn: press.drawn }), now: await $.clock.now(), shown: pathOf(st) });
  if (out.entry === undefined || 'said' in out) {
    if (out.entry !== undefined) {
      await entryShow($, out.entry);
      await checksRefresh(st, $, out.entry);
    }
    if ('said' in out) await say($, id, out.said);
    return;
  }
  const { entry } = out, label = fixLabel(entry, side, true, pathOf(st));
  // Owed from here on: a chat that ends before the prompt is taken opens the entry again.
  st.handing.add(entry);
  // The entry is closed on disk by now: a screen that cannot be brought up to date must not keep the prompt back.
  try {
    await entryShow($, entry);
    await update($, TURNED, () => null);
    await say($, id, undefined);
    await update($, SHOWN, (shown) => shown.filter((one) => one !== id));
  } catch (error) { fault(st, $, 'warning', 'hand-undrawn', 'handPress', error, 'a handed change could not be drawn'); }
  plog(st, $, 'info', 'change-handed', 'the person pressed: a change is handed to Claude', 'handPress', { id });
  // Not awaited: a running turn may hold it back.
  void handSend(st, $, entry, handText(entry, side, out.why, label), label);
}

/** Submits a handover; one the chat does not take opens the entry again and says why. */
async function handSend(st: State, $: EngineInterface, entry: PromptEntry, text: string, label: string): Promise<void> {
  try {
    // The prompt is on screen at once: as the next turn, or queued behind the running one.
    const sent = await $.prompt.submit({ text, consent: `Pressed “${label}”` });
    if (sent.drop !== undefined) {
      // A refusal is the chat's own doing (the person's interrupt, a hook), not a fault of the plugin.
      plog(st, $, 'info', 'hand-dropped', 'the chat did not take a handed change', 'handSend', { id: entry.id, why: sent.drop });
      await handBack(st, $, entry, sent.drop);
    }
  } catch (error) {
    fault(st, $, 'warning', 'hand-failed', 'handSend', error, 'a change could not be handed to Claude');
    await handBack(st, $, entry, message(error));
  } finally { st.handing.delete(entry); }
}

/** Opens a handed entry Claude never got, and says why. */
async function handBack(st: State, $: EngineInterface, entry: PromptEntry, why: string): Promise<void> {
  const { id } = entry;
  try {
    const stands = await inTurn(st, async () => (await entryChange(filesOf($), st.listDir, id, (disk) => (disk?.state === 'handed' ? { ...disk, state: 'open' } : undefined))) ?? (await entryRead(filesOf($), st.listDir, id)).entry);
    if (stands === undefined) return;
    await entryShow($, stands);
    // Another chat may have fixed or closed it meanwhile: then there is nothing left to hand over.
    if (stands.state !== 'open') return;
    if (entry.kind === 'conflict') await update($, SHOWN, (shown) => (shown.includes(id) ? shown : [id, ...shown]));
    await say($, id, `Not handed over: ${why}`);
  } catch (failed) { fault(st, $, 'error', 'hand-stuck', 'handSend', failed, 'a change was not handed to Claude, and its entry could not be opened again'); }
}

/** `id` null opens the list as it was left. */
async function paneOpen(st: State, $: EngineInterface, id: string | null, isFocused: boolean): Promise<void> {
  st.hasListKey = true;
  st.seen.clear();
  st.drawn = '';
  // Opened before anything is awaited: a key's hook has answered by the time the list is read, and an open after that counts
  // as unasked, which a narrow terminal leaves undrawn. A short terminal leaves an inline pane a few rows: there the list
  // takes the whole window until Escape.
  const opened = $.ui.open({ id: PANE, title: PANE_TITLE, closeOnEscape: true, rows: 30, columns: 84, ...(st.bandRows < SHORT_ROWS ? { placement: 'full' as const } : {}), ...(isFocused ? { focus: true as const } : {}) });
  const filled = async (): Promise<void> => {
    const wanted = id ?? await read($, OPEN), entry = (await inTurn(st, () => listRead(st, $))).find((one) => one.id === wanted);
    if (entry !== undefined) await checksRefresh(st, $, entry);
    await update($, OPEN, () => entry?.id ?? null);
  };
  await Promise.all([opened, filled()]);
}

/** Brings a row of the list to the top of its window: what a button that waits does instead of writing. A window that stood
 * there already moves nothing and draws nothing, so the list is drawn again whatever came of it. */
function listScroll(st: State, $: EngineInterface, row: number): Promise<unknown> {
  return $.ui.scroll({ to: { key: `p${row}` }, in: PANE, block: 'start' }).then(
    (out) => { if (out.deny !== undefined) fault(st, $, 'info', 'scroll-refused', 'listScroll', out.deny, 'the list was not scrolled to the rest of a change'); },
    (error: unknown) => fault(st, $, 'warning', 'scroll-failed', 'listScroll', error, 'the list could not be scrolled to the rest of a change')).then(() => $.ui.invalidate('ui.render'));
}

/** The engine moves the list's window by itself, over rows that changed or to the button Tab went to, and asks for no drawing
 * after: this asks for one once the window stands. */
function windowSettle(st: State, $: EngineInterface, now: number): void {
  st.movingUntil = now + SETTLE_MS;
  $.clock.after(SETTLE_MS, () => $.ui.invalidate('ui.render'));
}

/** Runs a press, clicked or keyed; one that fails says so where it was made. */
function pressDo(st: State, $: EngineInterface, press: Press): Promise<unknown> {
  return pressRun(st, $, press).catch((error: unknown) => {
    fault(st, $, 'error', 'press-failed', 'pressRun', error, `the press did not go through (${press.does})`);
    return 'id' in press ? say($, press.id, `That did not work: ${message(error)}`) : undefined;
  });
}

async function pressRun(st: State, $: EngineInterface, press: Press): Promise<void> {
  switch (press.does) {
    case 'write': case 'undo': return inTurn(st, () => changePress(st, $, press));
    case 'hand': return inTurn(st, () => handPress(st, $, press));
    case 'turn': { await update($, TURNED, () => ({ id: press.id, side: press.side })); return; }
    case 'back': { await update($, TURNED, () => null); return; }
    case 'list': return paneOpen(st, $, null, true);
    case 'open': return paneOpen(st, $, press.id, true);
    case 'fold': {
      const isOpening = (await read($, OPEN)) !== press.id;
      const entry = (await read($, ENTRIES)).find((one) => one.id === press.id);
      if (isOpening && entry !== undefined) await checksRefresh(st, $, entry);
      await update($, OPEN, () => (isOpening ? press.id : null));
      return;
    }
    case 'hush': { await update($, QUIET, (quiet) => quiet.filter((line) => line.id !== press.id)); return; }
    case 'dismiss': {
      await update($, SHOWN, (shown) => shown.filter((id) => id !== press.id));
      await say($, press.id, undefined);
      return inTurn(st, async () => {
        const entry = await entryChange(filesOf($), st.listDir, press.id, (disk) => (disk === undefined || disk.isSeen ? undefined : { ...disk, isSeen: true }));
        if (entry !== undefined) await entryShow($, entry);
      });
    }
  }
}

// ---- drawing -------------------------------------------------------------------------------------------------------------

type Ui = ReturnType<EngineInterface['ui']['resolve']>;

/** Rows of spans and buttons as the surface's elements. A colour is a theme key; the surface draws a button's key in its theme's accent. */
function rowsDrawn(st: State, $: EngineInterface, ui: Ui, rows: readonly Row[], hasKeys: boolean): RenderElement[] {
  const { Box, Button, Text } = ui;
  const spans = (list: readonly Span[]) => list.map((span, i) => (
    <Text key={`s${i}`} wrap="truncate" {...(span.color === undefined ? {} : { color: span.color })} {...(span.isBold === true ? { bold: true } : {})} {...(span.isDim === true ? { dimColor: true } : {})} {...(span.isStruck === true ? { strikethrough: true } : {})}>{span.text}</Text>
  ));
  return rows.map((row, y) => (
    <Box key={`row${y}`} flexDirection="row" height={1}>
      {row.length === 0 ? <Text> </Text> : row.map((part, x) => (isPress(part)
        ? <Box key={pressKey(part.press)} {...(part.isGrounded === true ? { backgroundColor: 'userMessageBackground' as const } : {})}><Button key={pressKey(part.press)} plain label={part.spans.map((span) => span.text).join('').trim()} {...(hasKeys && part.hotkey !== undefined ? { hotkey: part.hotkey } : {})} onPress={() => (part.unseen === undefined ? pressDo(st, $, part.press) : listScroll(st, $, part.unseen))}>{spans(part.spans)}</Button></Box>
        : <Box key={`t${x}`}>{spans([part])}</Box>))}
    </Box>
  )) as RenderElement[];
}

/** The person's home and the working folder shorten a path everywhere it is shown. */
const pathOf = (st: State) => (path: string): string => pathText(path, st);

// The marketplace auto-update's engine, built here so no `$` crosses an import; $.env.get takes only a literal name.
function autoUpdateIo($: EngineInterface): AutoUpdateIo {
  return {
    env: { xdgStateHome: () => $.env.get('XDG_STATE_HOME'), home: () => $.env.get('HOME'), configDir: () => $.env.get('CLAUDE_CONFIG_DIR'), disableAutoupdater: () => $.env.get('DISABLE_AUTOUPDATER') },
    exists: (path) => $.fs.exists(path),
    read: (path) => $.fs.read(path),
    run: (argv, timeoutMs, stdin) => $.process.run(argv, stdin === undefined ? { timeoutMs } : { timeoutMs, stdin }),
  };
}

export const register: Register = (on, options) => {
  const st: State = { listDir: '', cwd: '/', bandRows: Infinity, keys: drawnKeys(), hasListKey: false, toolsDue: TOOLS, isRetried: false, loaded: new Set(), looked: new Set(), offered: new Map(), steps: new Map(), ideas: [], told: new Set(), handing: new Set(), seen: new Map(), wrote: new Set(), drawn: '', movingUntil: 0, owed: [], work: Promise.resolve(), logWork: Promise.resolve(), logFailed: false };

  on('session.start', async ($, e, next) => {
    autoUpdateStart(autoUpdateIo($), (level, event, msg, where, detail) => plog(st, $, level, event, msg, where, detail));
    try {
      const home = await $.env.get('HOME') ?? await $.env.get('USERPROFILE'), config = await $.env.get('CLAUDE_CONFIG_DIR'), temporary = await $.env.get('TMPDIR');
      if (home !== undefined) st.home = home.replace(/\/+$/, '');
      st.cwd = e.cwd;
      if (temporary !== undefined) st.temporary = temporary;
      if (config !== undefined && config !== '') st.config = config; else if (st.home !== undefined) st.config = `${st.home}/.claude`;
      const { listDir, errors } = resolveOptions(options as Readonly<Record<string, unknown>>, { [ENV.listDir]: await $.env.get('FIX_YOUR_PROMPT_FILES_LIST_DIR') }, st.home);
      for (const error of errors) fault(st, $, 'error', 'list-dir-refused', 'session.start', error, listDir === undefined ? 'the list directory is refused' : `the list directory is refused, ${listDir} is used instead`);
      // A refused directory is never kept: every write of the list goes where this says.
      if (listDir === undefined) throw new Error('no home folder to keep the list under');
      st.listDir = listDir;
      await toolsRegister(st, $, 'session.start');
      await $.command.register({ name: COMMAND, description: 'The prompt conflicts and suggested changes Claude has met, with a fix for each' });
      await inTurn(st, () => listRead(st, $));
      // A reload of the code keeps what the host holds of this chat and drops the list key with the module.
      if (listKeyKept(Object.values(await read($, CALLS)).map(callOf), await read($, ENTRIES))) st.hasListKey = true;
      plog(st, $, 'info', 'started', 'the session started', 'session.start', { open: (await read($, ENTRIES)).filter((entry) => entry.state === 'open').length });
    } catch (error) {
      fault(st, $, 'error', 'start-failed', 'session.start', error, 'starting failed, conflicts may go unshown in this chat');
    }
    return next(e);
  });

  // Only the paths of the loaded files are taken here; the blocks go on as they came.
  on('prompt.context', async (_$, e, next) => {
    const out = await next(e);
    for (const file of out.instructionFiles ?? e.instructionFiles ?? []) st.loaded.add(file.path);
    return out;
  }).catch((_$, e, next) => next(e));

  on('classic.InstructionsLoaded', (_$, e, next) => {
    st.loaded.add(e.file_path);
    return next(e);
  }).catch((_$, e, next) => next(e));

  // A tool that missed the start is tried once more, before the turn's request. Coming late it changes the tool list, which
  // costs that one request its prompt cache; without it no conflict is ever shown.
  on('turn.start', async ($, e, next) => {
    if (st.toolsDue.length > 0 && !st.isRetried && st.listDir !== '') {
      st.isRetried = true;
      plog(st, $, 'warning', 'tools-late', 'tools missed the session start and are registered now, at the cost of one prompt cache miss', 'turn.start', { tools: st.toolsDue.map((tool) => tool.name) });
      await toolsRegister(st, $, 'turn.start');
    }
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('prompt.submit', async ($, e, next) => {
    st.looked.delete('');
    // What a background agent, a plugin or the person adds to running work goes on with it.
    if (e.turnId === undefined && e.origin.kind !== 'task-notification' && e.origin.kind !== 'plugin') st.steps.delete('');
    const owed = owedTake(st);
    if ((await read($, QUIET)).length > 0) await update($, QUIET, () => []);
    return next(owed.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...owed] });
  }).catch((_$, e, next) => next(e));

  for (const tool of [FLAG_TOOL, REFLECT_TOOL]) {
    on('tool.run', { tool: tool as 'mcp__fix-your-prompt-files__flag' }, async ($, e) => {
      const { tool_use_id: id, agentId } = e as unknown as { tool_use_id: string; agentId?: string }, by = agentId === undefined ? {} : { agentId };
      if (tool === REFLECT_TOOL) {
        const ideas = ideasOf(e);
        if (ideas === undefined) return { deny: 'A reflection needs the goal, the friction, and for each suggestion its prompt, the change and what it would have saved.' };
        const isInteractive = (await $.session.surfaces()).length > 0;
        const text = await inTurn(st, () => reflectionFile(st, $, ideas, { id, isInteractive, ...by }));
        const work = st.steps.get(agentId ?? '');
        st.steps.set(agentId ?? '', { count: work?.count ?? 0, isDue: false, isDone: true });
        return { result: text, content: [{ type: 'text', text }] };
      }
      // Before the empty-part check: a refused row would show the quoted instruction.
      const given = flagOf(e);
      if (isOwnSide(given)) {
        plog(st, $, 'info', 'conflict-refused', "a conflict with the plugin's own instruction was not kept", 'tool.run', { sources: Object.values(given.sides).map((side) => side.source), agent: agentId });
        return { result: OWN_REFUSED, content: [{ type: 'text', text: OWN_REFUSED }] };
      }
      const finding = findingOf(e);
      if (finding === undefined) return { deny: 'A source or an order is empty: name both files and quote both orders.' };
      const isInteractive = (await $.session.surfaces()).length > 0;
      const { entry, isRepeat } = await inTurn(st, async () => findingFile(st, $, finding, { id, isInteractive, now: await $.clock.now(), ...by }));
      if (!isInteractive && agentId !== undefined) st.owed.push(agentLine(entry));
      const { text } = flagAnswer({ isRepeat: isRepeat && entry.isSeen, isInteractive });
      return { result: text, content: [{ type: 'text', text }] };
    }).catch(($, _e, next) => {
      const text = lostAnswer(tool);
      fault(st, $, 'error', 'finding-lost', 'tool.run', next.error, 'a reported prompt problem could not be put on the list; Claude is told to say it in its reply');
      return { result: text, content: [{ type: 'text', text }] };
    });
  }

  // A loop whose list leaves a tool out (an agent with a fixed tool list) cannot act on the line that names it. The list
  // is only read here, never changed.
  for (const tool of [FLAG_TOOL, REFLECT_TOOL]) {
    on('tool.offer', { tool: tool as 'mcp__fix-your-prompt-files__flag' }, async (_$, e, next) => {
      const out = await next(e);
      if (e.for === 'list') st.offered.set(`${tool} ${e.agentId ?? ''}`, out.isOffered);
      return out;
    }).catch((_$, e, next) => next(e));
  }

  // The first tool result of each request carries the look line, so a conflict is weighed before anything is written; the
  // main chat's results also carry what it is owed. Work of several steps gets the reflect line on its way.
  on('tool.call', async ($, e, next) => {
    const result = await next(e), who = e.agentId ?? '';
    const isOwn = e.tool === FLAG_TOOL || e.tool === REFLECT_TOOL, lines = who === '' ? owedTake(st) : [];
    const isAsked = !isOwn && reflectDue(st, who, result.deny === undefined && result.isError !== true);
    // What is owed rides a refused or failed call too, the error kept whole: a final reply may follow it.
    if (result.deny !== undefined) return lines.length === 0 ? result : { ...result, deny: [result.deny, ...lines].join('\n\n') };
    if (result.isError === true) return lines.length === 0 ? result : { ...result, context: [...(result.context ?? []), ...lines] };
    if (e.tool === FLAG_TOOL) st.looked.add(who);
    else if (!st.looked.has(who) && !isOwn && isOffered(st, FLAG_TOOL, who)) { st.looked.add(who); lines.push(LOOK_LINE); }
    if (isAsked) lines.push(REFLECT_LINE);
    if (lines.length === 0) return result;
    plog(st, $, 'debug', 'model-told', `${lines.length} line(s) beside a ${e.tool} result`, 'tool.call', { agent: e.agentId });
    return { ...result, context: [...(result.context ?? []), ...lines] };
  }).catch((_$, e, next) => next(e));

  on('command.run', { command: COMMAND }, async ($, e) => {
    if ((await $.session.surfaces()).length === 0) {
      const entries = await inTurn(st, () => listRead(st, $));
      return { text: listText(entries, pathOf(st), await $.clock.now(), await read($, UNREAD)) };
    }
    await paneOpen(st, $, null, true);
    return { text: `${(await read($, ENTRIES)).filter((entry) => entry.state === 'open').length} open.` };
  }).catch(($, _e, next) => {
    fault(st, $, 'error', 'command-failed', 'command.run', next.error, 'the list could not be opened');
    return { text: `The list could not be read: ${message(next.error)}` };
  });

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    // The last drawing's keys answer until this one is ready: a letter pressed while the list is being read is not lost.
    // Two drawings can overlap: the one begun last has the keys, whichever ends first.
    const keysSet = st.keys.begin();
    const pass = () => { keysSet(new Map()); return next(e); };
    const draw = async () => {
      if (e.props.hasSurvey) return pass();
      st.bandRows = e.props.maxRows;
      const drawn = (rows: readonly Row[], side?: 'followed' | 'ignored') => {
        keysSet(e.props.isCollapsed ? new Map() : noticeKeys(rows, side));
        return rowsDrawn(st, $, ui, rows, true);
      };
      const entries = await read($, ENTRIES), shown = (await read($, SHOWN)).map((id) => entries.find((entry) => entry.id === id)).filter((entry) => entry !== undefined);
      const ui = $.ui.resolve(e), { Box } = ui, columns = e.props.bodyColumns, entry = shown[0];
      if (entry === undefined) {
        const quiet = (await read($, QUIET)).flatMap((line) => { const one = entries.find((each) => each.id === line.id); return one === undefined ? [] : [{ one, text: line.text }]; }).flatMap(({ one, text }, at) => quietRows(one, text, columns, at === 0));
        return quiet.length === 0 ? pass() : <Box flexDirection="column">{drawn(quiet.slice(0, Math.max(1, e.props.maxRows)))}</Box>;
      }
      const said = (await read($, SAID))[entry.id], turned = await read($, TURNED);
      const side = turned?.id === entry.id && turned.side !== 'wording' ? turned.side : undefined;
      const notice = noticeOf({ entry, checks: await read($, CHECKS), columns, rows: Math.max(4, e.props.maxRows), waiting: shown.length, open: entries.filter((one) => one.state === 'open').length, pathOf: pathOf(st), ...(said === undefined ? {} : { said }), ...(side === undefined ? {} : { turned: side }) });
      return <Box flexDirection="column">{drawn(notice, side)}</Box>;
    };
    // A drawing that fails empties the keys as its own turn, never a newer drawing's.
    return draw().catch((error: unknown) => { keysSet(new Map()); throw error; });
  }).catch(($, e, next) => {
    // One cut off for time never reached that: it clears as the newest.
    if (next.error.kind === 'timeout') st.keys.begin()(new Map());
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing above the prompt failed');
    return next(e);
  });

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e), { Box } = ui;
    const now = await $.clock.now(), open = await read($, OPEN), listed = listParts({ entries: await read($, ENTRIES), open, checks: await read($, CHECKS), said: await read($, SAID), columns: e.props.bodyColumns, now, pathOf: pathOf(st), unread: await read($, UNREAD), isFocused: e.props.isFocused, hasNotice: (await read($, SHOWN)).length > 0 });
    const drawn = JSON.stringify([open, listed, e.props.bodyColumns, e.props.scroll.bodyRows]);
    if (drawn !== st.drawn) windowSettle(st, $, now);
    st.drawn = drawn;
    const parts = seenParts(listed, st.seen, { ...e.props.scroll, isMoving: now < st.movingUntil }, e.props.bodyColumns, st.wrote);
    return (
      <Box flexDirection="column">
        {parts.map((part, i) => <Box key={`p${i}`}>{rowsDrawn(st, $, ui, [part.row], e.props.isFocused)}</Box>)}
      </Box>
    );
  }).catch(($, e, next) => {
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing the list failed');
    return next(e);
  });

  // Tab to a button outside the window moves the window.
  on('ui.focus', { requestId: PANE }, async ($, e, next) => {
    const out = await next(e);
    windowSettle(st, $, await $.clock.now());
    return out;
  }).catch((_$, e, next) => next(e));

  // `ctrl+x` and a button's letter presses it from the prompt, whatever is typed there, and from any plugin's row above it.
  // A pane with the keys presses its own buttons by their letters.
  on('ui.key', { plugin: '*', key: [...new Set(Object.values(KEYS))].map((letter) => `ctrl+x ${letter}`) }, ($, e, next) => {
    const press = letterPress(e.key.slice(-1), e.component, st.keys.now(), st.hasListKey);
    if (press === undefined) return next(e);
    // Not awaited: a key waits 50 ms for its hook, a press may write a file.
    void pressDo(st, $, press);
    return {};
  }).catch((_$, e, next) => next(e));

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    if (e.props.tool !== FLAG_TOOL && e.props.tool !== REFLECT_TOOL) return next(e);
    // A refused call shows the person nothing, not even the engine's own row. Read from the call itself, so a first
    // drawing, a reload and a resume all hide it.
    if (e.props.tool === FLAG_TOOL && isOwnSide(flagOf(e.props.input))) { const { Box } = $.ui.resolve(e); return <Box display="none" />; }
    const card = await cardOf($, e.props.tool_use_id);
    if (card === undefined) return next(e);
    const ui = $.ui.resolve(e), { Box } = ui, columns = (e.viewport?.columns ?? FALLBACK_COLUMNS) - 4;
    return <Box flexDirection="column" marginTop={1}>{rowsDrawn(st, $, ui, e.props.tool === REFLECT_TOOL ? ideaRows([card.entry, ...card.more], columns, pathOf(st)) : cardRows(card.entry, columns, pathOf(st), card.hasScreen), false)}</Box>;
  }).catch(($, e, next) => {
    fault(st, $, 'warning', 'draw-failed', 'ui.render', next.error, 'drawing the call in the transcript failed');
    return next(e);
  });

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    if ((e.props.tool !== FLAG_TOOL && e.props.tool !== REFLECT_TOOL) || (!JSON.stringify(e.props.output ?? '').includes(OWN_REFUSED) && (await cardOf($, e.props.tool_use_id)) === undefined)) return next(e);
    const { Box } = $.ui.resolve(e);
    return <Box display="none" />;
  });

  on('session.end', async ($, e, next) => {
    // A press on its way still adds its handover: the list's steps are waited for first. Bounded, so one that never ends
    // leaves the rest of this hook its part of the engine's own bound.
    await endFlush(st.work, (ms, signal) => $.clock.sleep(ms, { signal }));
    // A handover still queued ends with the chat: its entry must not stay closed.
    for (const entry of st.handing) await handBack(st, $, entry, 'the chat ended before it took the prompt');
    plog(st, $, 'info', 'ended', 'the session ended', 'session.end', { reason: e.reason });
    const late = await endFlush(st.logWork.then(() => (st.log === undefined ? undefined : flushQueue($, st.log.queue))), (ms, signal) => $.clock.sleep(ms, { signal }));
    if (late !== undefined) $.ui.log(`${NAME}: ${late}`, { to: 'debug' });
    st.log = undefined;
    return next(e);
  });
};

/** What a call filed. 0.1.1 filed the bare id, and the host's values outlive the reload that brings this version in. */
const callOf = (filed: PromptCall | string): PromptCall => (typeof filed === 'string' ? { id: filed, hasScreen: false } : filed);

async function cardOf($: EngineInterface, id: string): Promise<{ entry: PromptEntry; more: PromptEntry[]; hasScreen: boolean } | undefined> {
  const filed = (await read($, CALLS))[id], call = filed === undefined ? undefined : callOf(filed);
  if (call === undefined) return undefined;
  const entries = await read($, ENTRIES), [entry, ...more] = [call.id, ...(call.more ?? [])].flatMap((id) => entries.find((one) => one.id === id) ?? []);
  return entry === undefined ? undefined : { entry, more, hasScreen: call.hasScreen };
}
