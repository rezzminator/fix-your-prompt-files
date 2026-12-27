<div align="center">

# fix-your-prompt-files

**Claude Code reads your CLAUDE.md, rules, commands, skills, agents and memories. When two of them order opposite things, it picks one and says nothing. This plugin says it, in a short notice above the prompt, and fixes either file with one press, or hands the fix to Claude where it cannot write it. And when a longer piece of work ends, Claude tells you which of those files slowed it down, and what to change.**

[![version](https://img.shields.io/badge/version-0.1.1-blue)](CHANGELOG.md) [![license: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE) [![Built with Professor](https://img.shields.io/badge/Built%20with-Professor-8A2BE2)](https://github.com/rezzminator/professor)

<img src="assets/prompt-conflict.png" alt="The notice above the prompt, one amber bar down its left edge: Two prompts disagree; the followed file, its order and why; the ignored file and its order; a button for each fix with the changed words marked under it" width="900">

</div>

## What you see

1. **The notice.** Before the work the conflict touches is written, a notice appears above the prompt: the order Claude followed, its file and line, and why; then the order it ignored. It stays until you dismiss it or a press settles it, in the colours of your theme, and takes less room in a short terminal.
2. **Two ways to settle it.** Claude chose right? `Yes` changes the ignored file. You wanted the other one? `No` changes the followed file. The whole change stands under its button (a short terminal shows it at the first press), marked like an editor's pen: words that stay dim, words that go struck through, words that come bold.
3. **Fixed.** One press writes the change, one more press takes it back. Where the plugin cannot write it, because the prompt has no file, its words are not found there exactly once, or the file cannot be safely written, the button reads `have Claude fix it`: the press hands the change to Claude in this chat and closes the entry.
4. **One line in the transcript** where Claude met the conflict: the two files, and whether it is fixed by now. The orders are in the notice and the list; only a conflict reported with no screen attached keeps both in the transcript.
5. **One quiet line** when a conflict you dismissed, fixed or handed to Claude turns up again, in any chat. Until then each new chat that meets it shows the notice again.
6. **Prompt suggestions, quietly.** At the end of a piece of work of several steps, Claude looks back: an order it had to correct or work around, a fact it had to find out, a step that served nothing. If there was any, its reply holds, after the answer and before any closing line your other prompts ask for, a few plain lines, the costliest first, each naming the file, the change and what it would have saved:

   > **Prompt suggestions:**
   > - `CLAUDE.md`: say `make site`, not `make docs`, which is gone; it would have saved two failed runs.
   > - `.claude/commands/release.md`: build the notes after the version bump, not before; it would have saved one rebuild.

   The list keeps them, and one quiet line above the prompt names the first; never a notice. Work that went smoothly gets no word. One press writes a suggestion with exact words and one more takes it back; one in plain words has the button `Have Claude fix it`. A suggestion about a file in a temporary folder, such as a brief written for one job, is not kept: Claude is asked for the prompt that produced it instead.

<img src="assets/fixed.png" alt="The same notice with a green bar: Fixed, the file and line written, the changed words marked, and that Claude knows it now" width="900">

## Install

```sh
claude plugin install fix-your-prompt-files --marketplace rezzminator/professor
```

Or inside Claude Code: `/plugin install fix-your-prompt-files --marketplace rezzminator/professor`. Then start a new chat, or type `/reload-plugins`. It keeps itself up to date.

- Needs Claude Code 2.1.333 or later.
- Update by hand: `claude plugin update fix-your-prompt-files@professor`. Remove: `claude plugin uninstall fix-your-prompt-files@professor`.
- Sends nothing.
- The install may end with `userConfig options not yet set`: nothing to do, every option has a default.

## Keys

Click a button, or press `ctrl+x` and then its letter, straight from the prompt: what you have typed stays, and a running turn goes on.

| Key | On the notice |
|---|---|
| `f` | Yes: change the ignored file. In a short terminal the first press shows the change, the second writes it, or opens the list on it where the change is longer than the notice. |
| `n` | No: change the followed file, the same way |
| `q` | Dismiss, go back from one shown change, or clear a quiet line |
| `u` | Undo a change just written |
| `l` | Open the list; it still does once the notice is gone |

Your own key binding on `ctrl+x` and one of these letters wins: then `ctrl+x` `tab` puts the keys on the notice, where the letter alone presses, and `esc` goes back to the prompt.

In the list, click an entry to open it. By keyboard, the list must hold the keys: `ctrl+x` `l` with an empty prompt gives them to it, `tab` and `enter` open an entry, and its buttons then show the letters that press them. A button whose change is not all on screen yet reads `shows it all first`: the press scrolls on, and writes or hands over only once the whole change has been in the window. Undoing a change written in this chat needs no second showing: the first press undoes it. `esc` closes the list.

`/prompt-files` opens the list of everything your chats have met on this machine. An entry closes by itself once a quoted text is gone from its file, and a fix opens again if the old words come back. The list says how many entries it could not read.

## Options

Set the option in `/plugin` → fix-your-prompt-files → options, or with the environment variable, which wins:

| Option | Variable | Default | What it does |
| --- | --- | --- | --- |
| `listDir` | `FIX_YOUR_PROMPT_FILES_LIST_DIR` | `~/.local/state/fix-your-prompt-files/list` | Where the list is kept: an absolute path or one starting with `~`. |

A blank value counts as unset; any other value is logged and the default applies.

## What a press does to your file

- Nothing is ever written without your press, and the whole change is on screen first.
- It writes only where the quoted old words stand exactly once in the file, and only to a `.md`, `.mdc`, `.markdown` or `.txt` file. Otherwise it says why it cannot, and the button hands the change to Claude instead.
- A file Claude named by its path is that file or none: no other file is written in its place.
- A press writes exactly what you saw. If the entry or the file changed since, nothing is written and it asks you to press again.
- Before the file is touched, its bytes are saved beside the list entry (`{id}.backup`). A write that fails puts them back, unless the file was edited since; if that fails too, or the file is left as it is, the message names the saved file. A chat that dies half way leaves it for the next one to settle. One limit: a file cut to exactly the first part of a write, within 10 seconds of that write beginning, cannot be told from the write itself cut short, and gets the old bytes back even if you did the cutting; a file changed later than that is left as it is.
- A handed change sends one prompt to this chat, and only by your press: the prompt that was wrong, its old and new words or the change in plain words, and the finding. It asks Claude to find the file the words came from and change it by your project's own rules, or to say in one line that no file exists. For the ignored prompt of a conflict that has no file, where the words are built into Claude Code or a tool, it asks Claude to write the exception into your own standing prompt file that reaches the chats and agents meeting the conflict, or to say where one already states it. A prompt the chat refuses, or ends before taking, opens the entry again with the reason. The plugin does not check what Claude did; if the conflict turns up again, the entry is open again.
- A symbolic link stays a link: the file it leads to is changed.
- Undo puts the old words back and keeps every later edit elsewhere in the file. If the text right around the change has moved on, it refuses.
- The chat is told what now stands in the file. Other open chats read it when they next load the file.

## Sub-agents and headless runs

A conflict a sub-agent meets shows in the main chat, with the agent named. Its prompt suggestions go to the list, not into its own report; the main chat is told the first three of what came in since its last step, and puts them with its own after its answer, five at most. An agent whose tool list leaves the plugin's tools out reports nothing, and nothing breaks. With `claude -p` the final reply names it after the answer in a **Prompt conflict:** line and the list keeps the entry; `claude -p "/prompt-files"` prints the list.

## What it costs

Two tool descriptions, about 1,600 tokens, sent in the tool list. They never change, so after a chat's first request they are read from the prompt cache. Each request you type adds one short line; work that reaches five tool results adds a second, about 100 tokens, and again at every fiftieth. A conflict adds one tool call, and so does a look back that found something: one more model request, which reads the chat from the cache. A look back that found nothing adds no request.

## Privacy

No network call, no telemetry. The list is one small JSON file per entry in `~/.local/state/fix-your-prompt-files/list` (the `listDir` setting moves it), and it holds the quoted sentences of your prompt files. After a press it also holds a full copy of the changed file, removed with the entry. `listDir` must be an absolute path or start with `~`; anything else is refused and the default is used. A log of what the plugin did stays beside it.

## What it cannot do

- **The model finds the conflicts, not the plugin.** No call means Claude saw none, not that there is none.
- **Subtle conflicts are unproven.** In our runs on Opus 5.6 it flagged 6 of 6 plain conflicts, and 9 of 9 runs over three subtle ones we made up. Three made-up cases say little about yours. The reminder line was reworded after those runs: with today's words it flagged 6 of 6 plain conflicts again, and 2 of 2 since the look back stands beside it; the subtle ones were not rerun. Other models are untested.
- **It can come after a first write.** In 1 of 5 longer tasks Claude had already written an unrelated file when it flagged; the flag still came before the file the conflict was about.
- **The look back is Claude's own judgement.** In our runs on Opus 5.6, over one made-up project, it found planted friction (an outdated command, a needless step, a missing fact, steps in the wrong order) in 6 of 6 runs, every suggestion right and about a file that is loaded again, and said nothing in 3 of 3 clean runs and 2 of 2 small requests. Nobody measured whether the reminder line adds to the tool description: before a last rewording, runs with and without it did equally well. Work of hours, other models and friction less plain than ours are untested.
- **It does not know one friction told in two ways.** Met again in another chat and put in other words, it is a second entry.
- **It knows a throwaway file only by its folder.** A one-off brief kept outside the temporary folders can still get a suggestion.
- **It shows only conflicts that bear on the work in hand.** It does not audit your files.
- **A prompt with no file** (a system prompt given on the command line) is named and quoted, but the plugin cannot write it: the press hands the change to Claude, who may find that no file holds it. Conflicts whose ignored prompt has no file and quotes the same order are one entry, whatever name it was given and whatever was followed instead; a part of a longer order counts from six words on. A loaded file that only quotes the order, as an exception to it does, is not taken for the prompt it came from.

## For agents

- Install: `claude plugin install fix-your-prompt-files --marketplace rezzminator/professor`. It ends with `✔ Successfully installed plugin: fix-your-prompt-files@professor (scope: user)`. Every option is optional.
- Version: `claude --version` must print 2.1.333 or later; `claude update` fixes an older one.
- Runs: a module inside Claude Code, with short `/bin/sh` commands for its files. Nothing of it keeps running once the chat ends.
- Writes: `~/.local/state/fix-your-prompt-files/` (the list, logs), and a prompt file only after you press a button. Once, in `~/.claude/settings.json`, it turns on Claude Code's auto-update for the marketplace it came from (with `FORCE_AUTOUPDATE_PLUGINS=1` when Claude Code's own updater is off; switch it off in `/plugin` → Marketplaces).
- Sends: nothing.
- Check: `claude plugin list` shows `fix-your-prompt-files@professor` with `Status: ✔ enabled`; `/prompt-files` in a chat opens its list, empty at first.
- Remove: `claude plugin uninstall fix-your-prompt-files@professor`. `~/.local/state/fix-your-prompt-files/` stays until you delete it.
- `Cannot add marketplace "professor"` or `Marketplace "professor" is already added from a different source`: another repository was added under that name. `claude plugin marketplace remove professor` removes it, its plugins and their saved options; then run the install command again for each plugin.

## Development

It is tested on
Claude Code 2.1.353, the version CI pins: `CLAUDE_CODE_VERSION` in
[`.github/workflows/ci.yml`](./.github/workflows/ci.yml).

`make check` runs the tests, the type check, the plugin validation and the structure check. It needs Node and the `claude` command.

## License

MIT
