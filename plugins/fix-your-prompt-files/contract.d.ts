/** The smallest change that ends the trouble: `old` stands word for word in the file, `new` takes its place. */
export type PromptChange = { old: string; new: string };

/** One prompt of a finding: what the model called it, the file that is, and what it orders. */
export type PromptSide = {
  /** The name or path the model gave. */
  source: string;
  /** The file, absolute; absent when no file was found for `source`. */
  path?: string;
  /** Its order as quoted; for a badly worded prompt, what its words cost. */
  order: string;
  /** The quoted order stands in the file, so its disappearance closes the entry. */
  isQuoted: boolean;
  /** The change's old words stand in the file, so their disappearance closes the entry. */
  isOldFound: boolean;
  /** Where `path` leads through every link: what two names of one file share. */
  real?: string;
  /** Why no press may write this side, whatever the file holds. */
  blocked?: string;
  change: PromptChange;
};

/** Which prompt of a finding: the one the chat followed, the one it did not, or the only one there is. */
export type PromptSideName = 'followed' | 'ignored' | 'wording';

/** A change the person's press wrote, with what undoing it needs. */
export type PromptWritten = {
  side: PromptSideName;
  /** The file that was written: where a symbolic link leads. */
  real: string;
  old: string;
  new: string;
  /** The text around the change as written, and where it began, to find it again. */
  before: string;
  after: string;
  at: number;
  line: number;
  when: number;
};

/** A write under way, saved before the prompt file is touched; the file's bytes from before stand beside the entry. */
export type PromptPending = {
  what: 'write' | 'undo';
  written: PromptWritten;
  /** Where the words being replaced begin in the bytes from before. */
  at: number;
  when: number;
};

/** One entry of the list every chat on the machine shares. */
export type PromptEntry = {
  version: 1;
  id: string;
  kind: 'conflict' | 'wording';
  /** Milliseconds since the epoch: first met, last met. */
  first: number;
  last: number;
  /** How often chats met it. */
  times: number;
  /** The person dismissed it, fixed it or handed it to Claude: met again, it is one quiet line. */
  isSeen: boolean;
  /** Why the followed prompt won; empty for a wording. */
  why: string;
  /** `followed` and `ignored` for a conflict, `wording` alone for a wording. */
  sides: Partial<Record<PromptSideName, PromptSide>>;
  /** The type of the sub-agent that met it; absent for the main chat. */
  agent?: string;
  /** `handed`: the person's press gave the fix to Claude; met again, it is open again. */
  state: 'open' | 'fixed' | 'gone' | 'handed';
  written?: PromptWritten;
  pending?: PromptPending;
  /** Fixed, but the written words no longer stand as they were written. */
  moved?: true;
};

/** Whether a side's change can be written now, and why not. */
export type PromptCheck =
  | { isReady: true; line: number; real: string }
  | { isReady: false; why: string };

/** One line above the prompt that a repeat or a better wording earns. */
export type PromptQuiet = { id: string; text: string };

/** The entry a call filed, and whether the chat had a screen to show it on then. */
export type PromptCall = { id: string; hasScreen: boolean };

declare module 'claude-code' {
  interface PluginState {
    'fix-your-prompt-files': {
      /** The list as this chat last read it, newest first. */
      entries: PromptEntry[];
      /** The conflicts shown as the notice, the first on screen, until dismissed. */
      shown: string[];
      quiet: PromptQuiet[];
      /** By `{entry id}/{side}`. */
      checks: Record<string, PromptCheck>;
      /** The side whose change the notice shows in place of the two orders, in a short terminal. */
      turned: { id: string; side: PromptSideName } | null;
      /** The entry open in the pane. */
      open: string | null;
      /** How many list entries could not be read. */
      unread: number;
      /** What the last press came to, by entry. */
      said: Record<string, string>;
      /** What each flag call filed, by tool_use_id, for its card in the transcript. */
      calls: Record<string, PromptCall>;
    };
  }
}
