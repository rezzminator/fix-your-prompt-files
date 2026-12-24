# Contributing

Thanks for helping. This repository is the fix-your-prompt-files Claude Code plugin: it shows when two loaded prompt files order opposite things, and mends either file with one press. A change to the plugin's code follows the README's [Development](README.md#development) section.

## Reporting a problem

Open an issue. Include:

- what the two prompt files said, what was on screen, and the button or command you used;
- Claude Code's version (`claude --version`), the model and the terminal;
- what you expected, and the file's text before and after if a press changed it;
- the plugin log's rows for that moment (`$PLUGIN_LOG_DIR/fix-your-prompt-files`, else `~/.local/state/fix-your-prompt-files/logs`).

## Changing the code

1. Open an issue first for anything beyond a fix, so the behaviour can be agreed before the code.
2. A decision is a pure function in `plugins/fix-your-prompt-files/src/` with a table test in `tests/`, watched failing before the fix; `hooks/fix-your-prompt-files.tsx` only wires events to it.
3. The two tool descriptions in `src/tools.ts` are measured wording; open an issue before changing them.
4. Run `make check` before the pull request.

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md).
