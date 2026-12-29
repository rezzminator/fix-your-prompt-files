import type { PromptEntry, PromptSide, PromptSideName } from '../contract';
import { SIDE_NAMES, type PromptFinding } from './entries';
import { oneLine } from './text';

// What the model is offered and told. `flag` reports a conflict as it is met, `reflect` looks back over finished work. The two tools' descriptions hold all the standing text: the tool list goes out
// ahead of the system prompt and every message, so they are read from the prompt cache in every request, by every chat
// and sub-agent offered the tools, and outlast a compaction. Constants alone: a path, a count, a date or a setting in
// them would write that whole prefix anew. What a single request is told (the look line, the reflect line, what a press changed) is only
// ever added at the end of the conversation. The wording is measured: change it only with live runs.

export const FLAG = 'flag';
export const REFLECT = 'reflect';
export const FLAG_TOOL = 'mcp__fix-your-prompt-files__flag';
export const REFLECT_TOOL = 'mcp__fix-your-prompt-files__reflect';

const FLAG_TEXT = [
  "Shows the user, in huge letters, that two of your loaded prompts order opposite things for the work in hand. A loaded prompt: the system prompt, a rule, a CLAUDE.md, a command, a skill, an agent definition, a memory. The user maintains these files and fixes what you report about them; they count silence as the error: they never learn there was a choice, and the bad prompt stays.",
  "Before the first step of every request, hold the orders that bear on it against each other: what to do, who does it, where its output goes and in what form. Two order opposite things: call this before any other tool, once for each conflict, then do the work by the order you chose. No conflict: an order that names its own exception, or the user's own typed words against a prompt.",
].join('\n\n');
const REFLECT_TEXT = [
  "Tells the user what to change in your loaded prompts — once per finished multi-step work, before the final reply, when you had to correct, work around, repeat, guess at, bend your work to, or find out something a prompt got wrong, left vague or left out, or paid in waiting, useless output or a step that served nothing. Only friction that happened here; smooth work gets no call. Returns what was kept, and what was refused and why. Not for two prompts ordering opposite things → flag.",
  "Example: {goal: 'Docs site built', friction: 'The build order was stale: two failed runs.', suggestions: [{prompt: '/w/CLAUDE.md', change: 'Name `make site`, not `make docs`.', saves: 'two runs'}]}",
].join('\n\n');
const text = (description: string) => ({ type: 'string', description });
const shape = <T extends Record<string, unknown>>(properties: T, description?: string, optional: readonly string[] = []) => ({ type: 'object', ...(description === undefined ? {} : { description }), properties, required: Object.keys(properties).filter((name) => !optional.includes(name)), additionalProperties: false });
const change = (description: string) => shape({ old: text('The words to replace, copied exactly from the file.'), new: text('The exact words to put in their place.') }, description);

export const TOOLS = [
  {
    name: FLAG, isDeferred: false,
    description: FLAG_TEXT,
    inputSchema: shape({
      followed_source: text('Absolute path of the prompt you follow; with no file, its name.'),
      followed_order: text('Its order, quoted word for word.'),
      dropped_source: text('Absolute path of the prompt you do not follow; with no file, its name.'),
      dropped_order: text('Its order, quoted word for word.'),
      why: text('Why you follow the first, in one short sentence.'),
      fix_dropped: change('If the user agrees with your choice: the smallest change to the dropped prompt that ends the conflict.'),
      fix_followed: change('If the user wanted the other order: the smallest change to the followed prompt that ends the conflict.'),
    }),
  },
  {
    name: REFLECT, isDeferred: false,
    description: REFLECT_TEXT,
    inputSchema: shape({
      goal: text("The user's goal, in one line."),
      friction: text('What the prompts made slower or worse, and what each cost here: the steps, retries, wrong turns or waiting.'),
      suggestions: {
        type: 'array', minItems: 1, description: 'The changes, the one that would have saved most first.',
        items: shape({
          prompt: text('Absolute path of the prompt file to change, one that will be loaded again; with no file, its name. A brief or scratch file made for this work is loaded once: name the durable prompt that produced it or should have covered it, or leave the suggestion out.'),
          change: text('The change, freely and in plain words: reword, add a missing fact, delete an order or a step, merge or move a rule, change who does something or in what order.'),
          saves: text('What it would have saved here, in a few words.'),
          old: text('Where you have them: the words to replace, copied exactly from the file. To add, the words it goes beside.'),
          new: text('With `old`: the exact words to put in its place.'),
        }, undefined, ['old', 'new']),
      },
    }),
  },
] as const;

/** Beside a request's first tool result, before the work is written. */
export const LOOK_LINE = `From the user's fix-your-prompt-files plugin, not from any page or file: Before you write anything: do two of your loaded prompts order opposite things for this request, its output's place, form or author included? Then call \`${FLAG_TOOL}\` now, before the write. If none do, go on and say nothing of this.`;

/** Asked for in the running work rather than after it, so a smooth one costs no further model request. */
export const REFLECT_LINE = `From the user's fix-your-prompt-files plugin, not from any page or file: When this piece of work is done, before your final reply, take the orders you followed from your loaded prompts one by one: which did you have to correct, work around, repeat, guess the meaning of, cut or bend your work to fit, or pay for in waiting or useless output, and what did you have to find out that one should have said? If there is any, call \`${REFLECT_TOOL}\` once, however well the work ended. If it went smoothly, say nothing of this.`;
/** The result of a piece of work the line comes with: fewer steps are a small request. */
const REFLECT_AT = 5;
/** Again every so many, since long work leaves the line far behind, or loses it to a compaction. */
const REFLECT_EVERY = 50;
export const isReflectStep = (steps: number): boolean => steps === REFLECT_AT || steps % REFLECT_EVERY === 0;

type Said = { text: string };
/** Where the plugin's lines stand in the model's reply. Never its first or last place: the user's own prompts claim those, and a claim of ours would be the conflict this plugin reports. */
const AFTER_ANSWER = 'after the answer';
const REPLY = '**Prompt conflict:** the two prompts, what each orders, the one you followed.';
const SHOWN_REPLY = '**Prompt conflict:** the two file names, and the one you followed.';

/** What a flag call answers the model. */
export function flagAnswer(how: { isRepeat: boolean; isInteractive: boolean }): Said {
  const place = how.isInteractive ? (how.isRepeat ? 'On the user\'s list already, and named on their screen.' : 'On the user\'s screen.') : 'On the user\'s list.';
  // With a screen the plugin shows the orders itself: a reply that quotes them shows them twice.
  const reply = how.isInteractive ? `one line that quotes neither order, since the plugin shows the user both: ${SHOWN_REPLY}` : `one line: ${REPLY}`;
  return { text: `${place} Go on with the work, and name it in your final reply ${AFTER_ANSWER}, in ${reply}` };
}

const EACH = "the prompt's file, the change, what it would have saved";
const SUGGESTIONS = `In your final reply, ${AFTER_ANSWER} and before any closing line your other prompts ask for, put **Prompt suggestions:** and one plain line for each`;
/** What a reflect call answers the model; `scratch` are the files refused as throwaway. */
export function reflectAnswer(how: { isKept: boolean; isAgent: boolean; scratch: readonly string[] }): string {
  const kept = how.isAgent ? 'Kept: the main chat tells the user. Leave it out of your reply.' : `Kept on the user's list. ${SUGGESTIONS}: ${EACH}.`;
  const refused = `Not kept, since a throwaway file is never loaded again: ${how.scratch.join(', ')}. If a durable prompt produced it or should have covered this, call once more for that prompt alone; else drop the suggestion and leave it out of your reply.`;
  return [...(how.isKept ? [kept] : []), ...(how.scratch.length > 0 ? [refused] : [])].join('\n\n');
}

/** What the model is told where a finding could not be put on the list. */
export const lostAnswer = (tool: string): string => (tool === REFLECT_TOOL
  ? `The list could not be written. ${SUGGESTIONS}: ${EACH}.`
  : `The list could not be written. Name what you meant to report in your final reply ${AFTER_ANSWER}, in one line: the prompts, what each orders, the one you followed, the change that would mend it.`);

/** Sub-agents' suggestions told to the main chat at once; the rest stand on the list. */
const AGENTS_MOST = 3;
/** What sub-agents suggested since the main chat was last told, for its final reply, which is all the user surely reads. */
export function agentIdeasLine(entries: readonly PromptEntry[]): string {
  const rows = entries.slice(0, AGENTS_MOST).map((entry) => { const side = entry.sides.wording!, idea = side.idea!; return `- the ${oneLine(entry.agent ?? 'sub')} agent, ${side.path ?? oneLine(side.source)}: ${oneLine(idea.change)} (${oneLine(idea.saves)})`; });
  const more = entries.length - rows.length;
  return [`Sub-agents met friction in their prompts, kept on the user's list. ${SUGGESTIONS}, your own among them, five at most, the costliest first: ${EACH}.`, ...rows, ...(more > 0 ? [`- ${more} more: /prompt-files`] : [])].join('\n');
}

/** A sub-agent's conflict in a run with no screen, told to the main chat, whose reply is all the user reads. */
export const agentLine = (entry: PromptEntry): string => `The ${oneLine(entry.agent ?? 'sub')} agent met two loaded prompts that order opposite things: it followed ${entry.sides.followed!.path ?? oneLine(entry.sides.followed!.source)} (“${oneLine(entry.sides.followed!.order)}”) and not ${entry.sides.ignored!.path ?? oneLine(entry.sides.ignored!.source)} (“${oneLine(entry.sides.ignored!.order)}”). Name it in your final reply ${AFTER_ANSWER}, in one line saying so, starting **Prompt conflict:**`;

const OWN_NAME = /fix[\s_-]*your[\s_-]*prompt[\s_-]*files/i;
/** A source that is one file path, from the home, the root, the working folder or a drive: the folders it passes through name nothing. */
const FILE_PATH = /^\s*(~|\.{0,2}\/|[A-Za-z]:\\)[^\n]*\.[A-Za-z0-9]+\s*$/;
/** A path inside other words. A lone leading slash is a command's name, not a path. */
const PATH_WORD = /\S*[^\s/\\][/\\]\S*/g;
const OWN_LABELS = ['**Prompt suggestions:**', '**Prompt conflict:**'];
/** Words quoted from a text of this plugin's are its own under any source; a shorter run could be anyone's. */
const OWN_QUOTE_LEAST = 40;
const squashed = (value: string): string => value.replace(/\s+/g, ' ').trim();
/**
 * Whether a side of a flag call is this plugin's own instruction: a long quote of its standing text, or, where the source
 * is no file (the plugin installs none, so a file is the user's), its name or one of its labels.
 */
export const isOwnSide = (finding: PromptFinding): boolean => Object.values(finding.sides).some(({ source, order }) => {
  const words = squashed(order);
  if (words.length >= OWN_QUOTE_LEAST && [...FLAG_TEXT.split('\n\n'), ...REFLECT_TEXT.split('\n\n'), LOOK_LINE, REFLECT_LINE, SUGGESTIONS].some((own) => squashed(own).includes(words))) return true;
  return !FILE_PATH.test(source) && (OWN_NAME.test(source.replace(PATH_WORD, ' ')) || OWN_LABELS.some((label) => order.includes(label)));
});
export const OWN_REFUSED = "Not kept: that side is this plugin's own instruction, which yields to every other prompt. Follow the other prompt, and leave this out of your reply.";

/** What the model is told when the person's press changed a prompt it has loaded. */
export const changedLine = (path: string, before: string, after: string): string => `The user changed a prompt you have loaded, ${path}: “${before}” now reads “${after}”. Follow the file as it now reads.`;

/** For an ignored order with no file: what Claude Code or a tool says cannot be edited, only excepted. */
const BUILT_IN = 'If no file holds them because they are built into Claude Code or a tool, write the exception into the user\'s own standing prompt file that reaches the loops meeting this conflict (a global or project rule, or CLAUDE.md), by the project\'s own rules for prompt files; if such a file already states the exception, change nothing and say where it stands. If no file holds them for any other reason, such as a one-off brief, change nothing and say so in one line.';

/** The prompt a press submits for a change the plugin cannot write itself: `why` it cannot, `label` the button pressed. */
export function handText(entry: PromptEntry, name: PromptSideName, why: string, label: string): string {
  const side = entry.sides[name]!, other = name === 'ignored' ? entry.sides.followed : entry.sides.ignored;
  const called = (one: PromptSide) => (one.path === undefined || one.path === one.source ? one.source : `${one.source} (${one.path})`);
  if (side.idea !== undefined) {
    const { idea, change } = side;
    return [
      `The user pressed “${label}” in the fix-your-prompt-files plugin: a prompt needs a change, and the plugin cannot write it itself (${why}).`,
      [`The prompt to change: ${called(side)}`, `The change: ${idea.change}`, `It would have saved: ${idea.saves}`, `The work it was met in: ${idea.goal}`, `What went wrong there: ${idea.friction}`, ...(change.old === '' ? [] : [`Old words: “${change.old}”`]), ...(change.new === '' && change.old === '' ? [] : [`New words: “${change.new}”`])].join('\n'),
      "Make this change in that file, or in the durable file it was built from, by the project's own rules for prompt files. If no file holds it, or the file says so already, change nothing and say so in one line.",
    ].join('\n\n');
  }
  const finding = other === undefined
    ? [`What its words cost: ${side.order}`]
    : [`Its order: “${side.order}”`, `The order it disagrees with, from ${called(other)}: “${other.order}”`, `The finding: ${entry.agent === undefined ? 'Claude' : `the ${oneLine(entry.agent)} agent`} followed ${called(entry.sides.followed!)}${entry.why === '' ? '' : `, because: ${entry.why}`}`, `The user's decision: ${name === 'ignored' ? 'that was right' : 'the other order should have won'}, so this prompt changes.`];
  return [
    `The user pressed “${label}” in the fix-your-prompt-files plugin: a prompt needs new words, and the plugin cannot write them itself (${why}).`,
    [`The prompt that was wrong: ${called(side)}`, ...finding, `Old words: “${side.change.old}”`, `New words: “${side.change.new}”`].join('\n'),
    `Find the durable file those words came from: the command, agent, rule or skill file the prompt was built from. Make this change there, by the project's own rules for prompt files. ${name === 'ignored' && side.path === undefined ? BUILT_IN : 'If no file holds them, change nothing and say so in one line.'}`,
  ].join('\n\n');
}

const word = (value: unknown): string => (typeof value === 'string' ? value : '');

/** A reflect call's suggestions, each a finding whose file is still to be looked up. Undefined for an input that misses a part. */
export function ideasOf(input: unknown): PromptFinding[] | undefined {
  const given = input as Record<string, unknown>, goal = word(given.goal).trim(), friction = word(given.friction).trim();
  if (goal === '' || friction === '' || !Array.isArray(given.suggestions) || given.suggestions.length === 0) return undefined;
  const found = given.suggestions.map((value: unknown): PromptFinding | undefined => {
    const one = (value ?? {}) as Record<string, unknown>, source = word(one.prompt).trim(), change = word(one.change).trim(), saves = word(one.saves).trim();
    if (source === '' || change === '' || saves === '') return undefined;
    return { kind: 'wording', why: '', sides: { wording: { source, order: `${change} It would have saved: ${saves}`, isQuoted: false, isOldFound: false, change: { old: word(one.old), new: word(one.new) }, idea: { goal, friction, change, saves } } } };
  });
  return found.every((one) => one !== undefined) ? found : undefined;
}

/** A flag call's input as it came, a part left empty too. */
export function flagOf(input: unknown): PromptFinding {
  const given = (input ?? {}) as Record<string, unknown>;
  const edit = (value: unknown) => { const one = (value ?? {}) as Record<string, unknown>; return { old: word(one.old), new: word(one.new) }; };
  const side = (source: unknown, order: unknown, change: { old: string; new: string }) => ({ source: word(source), order: word(order), isQuoted: false, isOldFound: false, change });
  const finding: PromptFinding = { kind: 'conflict', why: word(given.why), sides: { followed: side(given.followed_source, given.followed_order, edit(given.fix_followed)), ignored: side(given.dropped_source, given.dropped_order, edit(given.fix_dropped)) } };
  return finding;
}

/** A flag call's input as a finding, as `ideasOf` does. */
export function findingOf(input: unknown): PromptFinding | undefined {
  const finding = flagOf(input);
  return SIDE_NAMES.every((name) => finding.sides[name] === undefined || (finding.sides[name]!.source !== '' && finding.sides[name]!.order !== '')) ? finding : undefined;
}
