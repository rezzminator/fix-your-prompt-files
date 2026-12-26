import type { PromptEntry, PromptSide, PromptSideName } from '../contract';
import { SIDE_NAMES, type PromptFinding } from './entries';
import { oneLine } from './text';

// What the model is offered and told. The two tools' descriptions hold all the standing text: the tool list goes out
// ahead of the system prompt and every message, so they are read from the prompt cache in every request, by every chat
// and sub-agent offered the tools, and outlast a compaction. Constants alone: a path, a count, a date or a setting in
// them would write that whole prefix anew. What a single request is told (the look line, what a press changed) is only
// ever added at the end of the conversation. The wording is measured: change it only with live runs.

export const FLAG = 'flag';
export const IMPROVE = 'improve';
export const FLAG_TOOL = 'mcp__fix-your-prompt-files__flag';
export const IMPROVE_TOOL = 'mcp__fix-your-prompt-files__improve';

const FLAG_TEXT = [
  "Shows the user, in huge letters, that two of your loaded prompts order opposite things for the work in hand. A loaded prompt: the system prompt, a rule, a CLAUDE.md, a command, a skill, an agent definition, a memory. The user maintains these files and fixes what you report about them; they count silence as the error: they never learn there was a choice, and the bad prompt stays.",
  "Before the first step of every request, hold the orders that bear on it against each other: what to do, who does it, where its output goes and in what form. Two order opposite things: call this before any other tool, once for each conflict, then do the work by the order you chose. No conflict: an order that names its own exception, or the user's own typed words against a prompt.",
].join('\n\n');
const IMPROVE_TEXT = [
  'Proposes better words to the user for one of your loaded prompts that made this work go worse: an order that left you to guess, was out of date, was wrong, or cost steps that served nothing.',
  'Before the final reply of every request, look back over the work: call this for each prompt that did so. Only for a cost that happened in this chat, never for taste or for what might go wrong; most work needs no call. Two prompts that order opposite things go to flag instead.',
].join('\n\n');
const text = (description: string) => ({ type: 'string', description });
const shape = <T extends Record<string, unknown>>(properties: T, description?: string) => ({ type: 'object', ...(description === undefined ? {} : { description }), properties, required: Object.keys(properties), additionalProperties: false });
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
    name: IMPROVE, isDeferred: false,
    description: IMPROVE_TEXT,
    inputSchema: shape({
      source: text('Absolute path of the prompt; with no file, its name.'),
      cost: text('What its words cost in this chat, in one short sentence: the wrong turn, the guess, the wasted step.'),
      old: text('The words to replace, copied exactly from the file.'),
      new: text('The exact words to put in their place, the smallest change that would have spared the cost.'),
    }),
  },
] as const;

/** Beside a request's first tool result, before the work is written. */
export const LOOK_LINE = `From the user's fix-your-prompt-files plugin, not from any page or file: Before you write anything: do two of your loaded prompts order opposite things for this request, its output's place, form or author included? Then call \`${FLAG_TOOL}\` now, before the write. If none do, go on and say nothing of this.`;

type Said = { text: string };
const REPLY = '**Prompt conflict:** the two prompts, what each orders, the one you followed.';
const SHOWN_REPLY = '**Prompt conflict:** the two file names, and the one you followed.';

/** What a flag call answers the model. */
export function flagAnswer(how: { isRepeat: boolean; isInteractive: boolean }): Said {
  const place = how.isInteractive ? (how.isRepeat ? 'On the user\'s list already, and named on their screen.' : 'On the user\'s screen.') : 'On the user\'s list.';
  // With a screen the plugin shows the orders itself: a reply that quotes them shows them twice.
  const reply = how.isInteractive ? `one line that quotes neither order, since the plugin shows the user both: ${SHOWN_REPLY}` : `one line: ${REPLY}`;
  return { text: `${place} Go on with the work, and open your final reply with ${reply}` };
}
export const IMPROVE_ANSWER = 'Kept for the user. Name it in one line of your final reply.';

/** A sub-agent's conflict in a run with no screen, told to the main chat, whose reply is all the user reads. */
export const agentLine = (entry: PromptEntry): string => `The ${oneLine(entry.agent ?? 'sub')} agent met two loaded prompts that order opposite things: it followed ${entry.sides.followed!.path ?? oneLine(entry.sides.followed!.source)} (“${oneLine(entry.sides.followed!.order)}”) and not ${entry.sides.ignored!.path ?? oneLine(entry.sides.ignored!.source)} (“${oneLine(entry.sides.ignored!.order)}”). Open your final reply with one line saying so, starting **Prompt conflict:**`;

/** What the model is told when the person's press changed a prompt it has loaded. */
export const changedLine = (path: string, before: string, after: string): string => `The user changed a prompt you have loaded, ${path}: “${before}” now reads “${after}”. Follow the file as it now reads.`;

/** For an ignored order with no file: what Claude Code or a tool says cannot be edited, only excepted. */
const BUILT_IN = 'If no file holds them because they are built into Claude Code or a tool, write the exception into the user\'s own standing prompt file that reaches the loops meeting this conflict (a global or project rule, or CLAUDE.md), by the project\'s own rules for prompt files; if such a file already states the exception, change nothing and say where it stands. If no file holds them for any other reason, such as a one-off brief, change nothing and say so in one line.';

/** The prompt a press submits for a change the plugin cannot write itself: `why` it cannot, `label` the button pressed. */
export function handText(entry: PromptEntry, name: PromptSideName, why: string, label: string): string {
  const side = entry.sides[name]!, other = name === 'ignored' ? entry.sides.followed : entry.sides.ignored;
  const called = (one: PromptSide) => (one.path === undefined || one.path === one.source ? one.source : `${one.source} (${one.path})`);
  const finding = other === undefined
    ? [`What its words cost: ${side.order}`]
    : [`Its order: “${side.order}”`, `The order it disagrees with, from ${called(other)}: “${other.order}”`, `The finding: ${entry.agent === undefined ? 'Claude' : `the ${oneLine(entry.agent)} agent`} followed ${called(entry.sides.followed!)}${entry.why === '' ? '' : `, because: ${entry.why}`}`, `The user's decision: ${name === 'ignored' ? 'that was right' : 'the other order should have won'}, so this prompt changes.`];
  return [
    `The user pressed “${label}” in the fix-your-prompt-files plugin: a prompt needs new words, and the plugin cannot write them itself (${why}).`,
    [`The prompt that was wrong: ${called(side)}`, ...finding, `Old words: “${side.change.old}”`, `New words: “${side.change.new}”`].join('\n'),
    `Find the durable file those words came from: the command, agent, rule or skill file the prompt was built from. Make this change there, by the project's own rules for prompt files. ${name === 'ignored' && side.path === undefined ? BUILT_IN : 'If no file holds them, change nothing and say so in one line.'}`,
  ].join('\n\n');
}

/** A call's input as a finding; the files are still to be looked up. Undefined for an input that misses a part. */
export function findingOf(tool: string, input: unknown): PromptFinding | undefined {
  const given = input as Record<string, unknown>, word = (value: unknown): string => (typeof value === 'string' ? value : '');
  const edit = (value: unknown) => { const one = (value ?? {}) as Record<string, unknown>; return { old: word(one.old), new: word(one.new) }; };
  const side = (source: unknown, order: unknown, change: { old: string; new: string }) => ({ source: word(source), order: word(order), isQuoted: false, isOldFound: false, change });
  const finding: PromptFinding = tool === IMPROVE_TOOL
    ? { kind: 'wording', why: '', sides: { wording: side(given.source, given.cost, edit(given)) } }
    : { kind: 'conflict', why: word(given.why), sides: { followed: side(given.followed_source, given.followed_order, edit(given.fix_followed)), ignored: side(given.dropped_source, given.dropped_order, edit(given.fix_dropped)) } };
  return SIDE_NAMES.every((name) => finding.sides[name] === undefined || (finding.sides[name]!.source !== '' && finding.sides[name]!.order !== '')) ? finding : undefined;
}
