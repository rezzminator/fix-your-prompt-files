# Changelog

Every release of fix-your-prompt-files. Versions follow [semantic versioning](https://semver.org); each release is the `main` commit tagged `fix-your-prompt-files--v<version>`, with a GitHub release carrying the section below.

## [0.1.1] — 2026-12-24

### Added

- `fix-your-prompt-files`, the first release: when two loaded prompt files order opposite things, a notice above the prompt shows both orders, the one Claude followed and why.
- A fix on each side that one press writes and one press undoes, the whole change on screen first, marked word by word, and the original bytes saved beside the list entry. For a prompt with no file the new words are only copied to the clipboard.
- A card in the transcript, one quiet line when a dismissed or fixed conflict turns up again, and quiet suggestions for badly worded prompts.
- `/prompt-files` lists everything your chats have met on this machine; sub-agent and `claude -p` runs report too.
- The `listDir` option and the `FIX_YOUR_PROMPT_FILES_LIST_DIR` variable choose where the list is kept.
- `libexec/doctor` judges the plugin's log folder, error and warning rows, locks, level file sizes and the list folder.
