# Changelog

Every release of fix-your-prompt-files. Versions follow [semantic versioning](https://semver.org); each release is the `main` commit tagged `fix-your-prompt-files--v<version>`, with a GitHub release carrying the section below.

## [Unreleased]

### Changed

- A button's letter is now `f` Yes, `n` No, `u` undo, `l` list and `q` dismiss, back or clear, since Claude Code takes other `ctrl+x` letters itself. The copy button is gone.
- Where the plugin cannot write a change, because the prompt has no file, its words are not found exactly once, or the file cannot be safely written, the button hands it to Claude in the same chat and closes the entry; nothing is copied to the clipboard. A refused handover reopens the entry with its reason.
- In the list, a button that writes, undoes or hands over first scrolls until its whole change has been in the window; the press after that acts.

### Fixed

- Every button in the notice and in the list does what it says, by click and by key. `ctrl+x` and a button's letter presses it straight from the prompt (unless your own key binding takes that pair), and the list draws letters only while it holds the keys.
- `ctrl+x` `l` from the prompt opens the list in a terminal narrower than 144 columns too.
- In a short terminal (102 columns by 50 rows, say), `f` or `n` in the list no longer writes a change that is off screen.

## [0.1.1] — 2026-12-24

### Added

- `fix-your-prompt-files`, the first release: when two loaded prompt files order opposite things, a notice above the prompt shows both orders, the one Claude followed and why.
- A fix on each side that one press writes and one press undoes, the whole change on screen first, marked word by word, and the original bytes saved beside the list entry. For a prompt with no file the new words are only copied to the clipboard.
- A card in the transcript, one quiet line when a dismissed or fixed conflict turns up again, and quiet suggestions for badly worded prompts.
- `/prompt-files` lists everything your chats have met on this machine; sub-agent and `claude -p` runs report too.
- The `listDir` option and the `FIX_YOUR_PROMPT_FILES_LIST_DIR` variable choose where the list is kept.
- `libexec/doctor` judges the plugin's log folder, error and warning rows, locks, level file sizes and the list folder.
