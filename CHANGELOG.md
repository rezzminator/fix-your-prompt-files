# Changelog

Every release of fix-your-prompt-files. Versions follow [semantic versioning](https://semver.org); each release is the `main` commit tagged `fix-your-prompt-files--v<version>`, with a GitHub release carrying the section below.

## [0.2.0] — 2026-12-29

### Added

- Prompt suggestions: at the end of a piece of work of several steps Claude looks back over it, and where a loaded prompt was wrong, left something out or ordered a step that served nothing, its reply holds, after the answer, the changes it suggests, the costliest first. A suggestion may be of any kind (reword, add a fact, drop or move a step, change who does what) and stands on the list: with exact words one press writes it, in plain words one press hands it to Claude.
- A sub-agent's suggestions reach the main chat's reply, three at most at a time; the rest stand on the list.
- The first session turns on Claude Code's auto-update for the marketplace the plugin was installed from, once; a setting you made stays. Turn it off in `/plugin` → Marketplaces.
- On a Claude Code older than 2.1.333 the chat's start says so in one line and names the fix, `claude update`.
- The README has a section for agents, and `llms.txt` points at it: the command, the minimum version, what the plugin runs, writes and sends, how to check it and how to remove it.

### Changed

- The `improve` tool is now `reflect`, called once for a finished piece of work with all its suggestions, instead of once for each badly worded prompt. Entries it filed stay on the list and can still be pressed, and chats on an earlier version can read and press the new ones.
- A suggestion about a file in a temporary folder is no longer kept: Claude is asked for the prompt that produced it instead.
- `Better words` reads `Suggested change`, and the transcript shows one line for each suggestion of a look back.
- One command installs the plugin: `claude plugin install fix-your-prompt-files --marketplace rezzminator/professor`. This repository's own marketplace is now named `fix-your-prompt-files` (was `professor`), so it no longer blocks the `professor` one, or the other way round. An install made from this repository's address keeps updating. A machine that added this repository as `professor` earlier is still refused when it adds the family: `claude plugin marketplace remove professor` clears it, removing those plugins and their saved options, then install again.
- Conflicts whose ignored prompt has no file and quotes the same order are one entry, met again, whatever name the order's source was given and whatever was followed; a part of a longer order counts from six words on. For such an order, built into Claude Code or a tool, `have Claude fix it` asks Claude to write the exception into your own standing prompt file, or to say where it already stands.
- With a screen attached, a conflict's row in the transcript is one line: the two files and its state. The orders show in the notice and the list, and Claude is asked to name the two files in its reply without quoting them; `ctrl+x` `l` opens the list once a chat has met a conflict, with or without a notice on screen. A conflict reported with no screen keeps both orders in its row.
- A button's letter is now `f` Yes, `n` No, `u` undo, `l` list and `q` dismiss, back or clear, since Claude Code takes other `ctrl+x` letters itself. The copy button is gone.
- Where the plugin cannot write a change, because the prompt has no file, its words are not found exactly once, or the file cannot be safely written, the button hands it to Claude in the same chat and closes the entry; nothing is copied to the clipboard. A refused handover reopens the entry with its reason.
- In the list, a button that writes, undoes or hands over first scrolls until its whole change has been in the window; the press after that acts. Undoing a change written in this chat needs no scroll.

### Fixed

- A loaded file that only quotes an order, as an exception to it does, is no longer taken for a prompt with no file that gave it.
- Every button in the notice and in the list does what it says, by click and by key. `ctrl+x` and a button's letter presses it straight from the prompt (unless your own key binding takes that pair), and the list draws letters only while it holds the keys.
- `ctrl+x` `l` from the prompt opens the list in a terminal narrower than 144 columns too.
- In the list, a button answers at once after the list got shorter under a scrolled window, or after `tab` moved the window; before, it could stay at `shows it all first` until the list was closed.
- `u` in the list undoes a change written in this chat at the first press, wherever the list is scrolled.
- In a short terminal `n` on the notice shows the change to the followed file, as `f` does for the ignored one, and the letter of a change too long for the notice opens the list on it.
- A press no longer takes another chat's write to the same entry for its own when both began at the same moment.
- An undo that fails and cannot put the file back, or that changes the file but cannot save the list, names the saved file as the text from before the undo.
- Putting a cut-short write back no longer undoes a later edit that shortened the file, if that edit came more than 10 seconds after the write began. An earlier one that leaves exactly the first part of the write cannot be told from it, and is still put back over.
- In a short terminal (102 columns by 50 rows, say), `f` or `n` in the list no longer writes a change that is off screen.
- A press that cannot claim its entry, and so writes nothing, leaves the bytes saved by an earlier press as they were.
- A list save that fails after a write was given up is reported, and when the file had changed the press says to press again in a minute.
- A press on an entry whose saved bytes cannot be read names the file and what to do, instead of saying `try again in a minute` for good.
- A log writer no longer waits on a lock it already holds, which could hold every other log writer for up to 10 s.

## [0.1.1] — 2026-12-24

### Added

- `fix-your-prompt-files`, the first release: when two loaded prompt files order opposite things, a notice above the prompt shows both orders, the one Claude followed and why.
- A fix on each side that one press writes and one press undoes, the whole change on screen first, marked word by word, and the original bytes saved beside the list entry. For a prompt with no file the new words are only copied to the clipboard.
- A card in the transcript, one quiet line when a dismissed or fixed conflict turns up again, and quiet suggestions for badly worded prompts.
- `/prompt-files` lists everything your chats have met on this machine; sub-agent and `claude -p` runs report too.
- The `listDir` option and the `FIX_YOUR_PROMPT_FILES_LIST_DIR` variable choose where the list is kept.
- `libexec/doctor` judges the plugin's log folder, error and warning rows, locks, level file sizes and the list folder.
