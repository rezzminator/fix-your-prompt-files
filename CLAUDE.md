# fix-your-prompt-files — a Claude Code function-hooks plugin: shows when two loaded prompt files order opposite things, says after longer work which prompts slowed it down, and mends any of them with one press

Public repository: every tracked file ships to whoever clones it, and a merge into `main` reaches every user's next plugin update. A press rewrites the user's own prompt files: a careless edit to that path loses their words. `README.md` is the behavioural spec.

Where Vocabulary or Runtime disagrees with the code on a path, command or convention, follow the code and name each mismatch in your reply; `# Rules` binds regardless.

# Vocabulary

- marketplace: the repo root's listing, marketplace name `fix-your-prompt-files`; the plugin installs as `fix-your-prompt-files@professor` from Professor's marketplace, `fix-your-prompt-files@fix-your-prompt-files` from this one · `.claude-plugin/marketplace.json`
- plugin: everything that installs and nothing else, since the official plugin directory scans only this folder; its `tests/` is the one dev folder `claude plugin test` requires there · `plugins/fix-your-prompt-files/`
- manifest: version and `userConfig` · `plugins/fix-your-prompt-files/.claude-plugin/plugin.json`
- hooks module: the one module `hooks.json` loads, a thin adapter over `src/`, and the only code holding `$` · `plugins/fix-your-prompt-files/hooks/fix-your-prompt-files.tsx`
- `src/`: every decision, wording and measurement, without `$`; what touches files takes an interface the hooks module hands in, `Files` for prompt files and the list · `plugins/fix-your-prompt-files/src/`
- tools: `flag` reports a conflict as it is met, `reflect` looks back once over finished work and suggests changes to the prompts that slowed it; the model finds both, the plugin finds none · `plugins/fix-your-prompt-files/src/tools.ts`
- look line: the one line beside each request's first tool result, for each loop offered the flag tool (a sub-agent with no recorded offer gets none), naming the plugin and asking whether two loaded prompts conflict · `LOOK_LINE` in `plugins/fix-your-prompt-files/src/tools.ts`
- reflect line: the line beside the fifth tool result of a loop's piece of work and every fiftieth (the next successful one where that call failed), for each loop offered the reflect tool, until that loop has called it; a sub-agent's whole run is one piece, and in the main chat a new request starts one, while a prompt added to a running turn, a background task's notification or a plugin's prompt does not · `REFLECT_LINE`, `isReflectStep` in `plugins/fix-your-prompt-files/src/tools.ts`, counted in the hooks module
- entry: one conflict or one suggested change (kind `wording`), one JSON file · `plugins/fix-your-prompt-files/contract.d.ts`, `plugins/fix-your-prompt-files/src/entries.ts`
- list: the directory of entries every chat on the machine shares, read afresh by a sweep that settles, closes and reopens them · `plugins/fix-your-prompt-files/src/store.ts`, `plugins/fix-your-prompt-files/src/sweep.ts`
- side: one prompt of an entry with its change: `followed` and `ignored` for a conflict, `wording` alone for a suggested change, whose plain words stand in `idea` (absent on entries filed by 0.1.1), its change and saving again in `order`, the only plain words a chat on 0.1.1 shows · `plugins/fix-your-prompt-files/contract.d.ts`
- notice: a new conflict drawn small above the prompt until dismissed or handed over · `plugins/fix-your-prompt-files/src/notice.ts`
- quiet line: the one line a `reflect` call, or a conflict dismissed, fixed or handed over before, gets instead of a notice · `plugins/fix-your-prompt-files/src/list.ts`
- press: the user's click or key on a button; a write or an undo runs `pressApply`; a side the plugin cannot write itself (no file, a suggestion that quotes no words to replace, or anything that keeps the write out: its words not found or found more than once, or a file that cannot be read or safely written) is handed over to Claude as a prompt by `pressHand`, the entry closing at once and opening again with the reason when the chat refuses the prompt or ends before taking it · `plugins/fix-your-prompt-files/src/apply.ts`
- backup: the prompt file's bytes from before the last change, `{id}.backup` beside the entry · `plugins/fix-your-prompt-files/src/store.ts`
- kit test: the function-hook test on the `claude plugin test` kit, driving presses and the shared list end to end · `plugins/fix-your-prompt-files/tests/fix-your-prompt-files.test.tsx`
- unit tests: vitest, one file per concern · `tests/`
- plugin API: written by Claude Code, the truth for every hook's shape; grep it before using an event · `types/claude-code.d.ts`
- structure check: the leak scan and the standalone scan · `scripts/check-structure.mjs`
- release check: the version places, the README's tested-on Claude Code, the dated CHANGELOG section · `scripts/release-check.sh`
- doctor: read-only health lines from the plugin log and the options · `plugins/fix-your-prompt-files/libexec/doctor`
- screenshots: the README's pictures of the notice · `assets/`
- CI: `ci.yml` the one check, `check.yml` the same `check` job on demand, `publish.yml` the release · `.github/workflows/`
- gitter: the one git writer · `.claude/agents/gitter.md`

# Runtime

## Local

- Bare binary: on this host `claude` on `PATH` is pfm's launcher, so every gate and live probe puts the bare Claude Code binary first: `PATH=/tmp/professor/fix-your-prompt-files/bin:$PATH`, that folder holding a `claude` link to it.
- Full check, from the repo root: `PATH=/tmp/professor/fix-your-prompt-files/bin:$PATH make check` runs `npm ci`, `npm test` (vitest over `tests/`, then `claude plugin test plugins/fix-your-prompt-files`), `npm run typecheck`, `npm run validate:plugin` (`claude plugin validate --strict`), `npm run check:structure`, under mise `node@22` with `CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1`. Without `claude` on `PATH` a step prints `NOT RUN: missing claude` and exits 3, never a pass.
- One concern: `mise exec node@22 -- npx vitest run tests/{concern}.test.ts`.
- `make release-check` runs `check`, then `release` (`scripts/release-check.sh` against the version on `origin`'s `main`, `0.0.0` when unreadable, and the CHANGELOG section yielding notes); run it after `git fetch origin main`.
- Live check: `FIX_YOUR_PROMPT_FILES_LIST_DIR={scratch dir} CLAUDE_CODE_ENABLE_FUNCTION_HOOKS=1 claude --plugin-dir plugins/fix-your-prompt-files` on the bare binary, any installed copy disabled for that run; without the variable the probe's entries land in the user's own list.
- Logs: `$PLUGIN_LOG_DIR/fix-your-prompt-files`, else `~/.local/state/fix-your-prompt-files/logs`.

## CI

- `.github/workflows/ci.yml` runs on a pull request into `main` only: `make check` on `ubuntu-latest` and `macos-15`, and `make release`; its `ci` job passes only when every job succeeded. No workflow runs on a push.
- `gh workflow run check.yml --ref {branch}` runs the `check` job on demand and gates nothing.
- `.github/workflows/publish.yml` runs on the merge into `main`: tags the merge commit `fix-your-prompt-files--v{X.Y.Z}` and publishes the GitHub release from that version's CHANGELOG section.

# Rules

## Sacred ground

- **Every commit on `develop` or a work branch is pushed at once, unasked; no tag or release without the owner's ask in that turn**: a green gate, a pushed commit or a finished task is not one.
- **`main` is release-only**: it moves only by merging the `develop → main` pull request, with a merge commit, never a squash, after `ci` passes; never a direct push.
- **Nothing identifying ships**: no machine-absolute path, personal data or private project name in a tracked file, commit message or pull request body · guard `scripts/check-structure.mjs`
- **Never start a chat through pfm's launcher**: a probe through it moves the owner's live Herdr chats; the bare binary under § Local only.
- **No prompt file is ever written without the user's press**: a press writes only the change drawn on screen, after the backup is saved and read back; the one write without a press puts the backup's bytes back over a pressed write that was cut short · guard `plugins/fix-your-prompt-files/tests/fix-your-prompt-files.test.tsx`
- **The plugin sends nothing anywhere**: no network call, install count or telemetry; the list and its backups hold the user's own prompt text.

## Git

- Git writes go through gitter.
- Every change lands on `develop`, by a commit or a pull request; never force-push or delete `develop`.

## Code

- A new behaviour lands in `plugins/fix-your-prompt-files/src/` with its test, in `tests/` or the kit test, watched failing first; the hooks module only wires events to it.
- The tools' names, order, descriptions and input schemas are constants, the same in every chat: they stand in the prompt cache ahead of everything else, so a path, count, date or setting in them rewrites that whole prefix. What one request is told goes at the end of the conversation, as the look line and the reflect line do.
- The wording of the two tool descriptions, the look line and the reflect line is measured by live runs: it changes only with a new measurement, and the same commit updates the README's figures (§ What it costs, § What it cannot do).
- A prompt file is written only by `plugins/fix-your-prompt-files/src/apply.ts`, conditional on the version it read; a write or undo button carries the change it is drawn under as `drawn`, and a press whose file or words differ from it writes nothing.
- An entry changes only through `entryChange` (`plugins/fix-your-prompt-files/src/store.ts`), applied to what stands on disk at that moment: other chats, some on another plugin version, write the same list. A changed entry shape changes `PromptEntry` and `entryParse` together.
- `$` is passed only to functions declared at the top level of the hooks module, always spelled `$.noun.event(...)`, and `$.env` names are string literals: Claude Code checks this statically and otherwise loads the module with zero hooks. `npm run validate:plugin` catches it.
- Every option is also a variable `FIX_YOUR_PROMPT_FILES_{OPTION}`: variable > option (`pluginConfigs`, `/config`) > default; unset or blank is absent; a bad value is named in the log and the default applies. A new option adds its variable in `plugins/fix-your-prompt-files/src/options.ts`, its literal `$.env.get` in the hooks module, its `userConfig` key, its README row and its case in `tests/options.test.ts`.
- At the first session start in a config directory the plugin turns on Claude Code's auto-update for its marketplace in `settings.json`, once: an `autoUpdate` the user set, before or after, stays · `plugins/fix-your-prompt-files/src/auto-update.ts`
- Standalone: no Professor path, agent or wording in the plugin's code or a file it writes; credit only in the README and manifest. `npm run check:structure` fails `professor` or `pfm` in `plugins/fix-your-prompt-files/{hooks,src}/`.

## Branches and releases

- `main` holds only releases; the merge commit keeps both branches on one history.
- A change's notes go under `## [Unreleased]` in `CHANGELOG.md` until a release renames that heading.
- A version bump moves `plugins/fix-your-prompt-files/.claude-plugin/plugin.json`, `package.json`, `package-lock.json`, `plugins/fix-your-prompt-files/src/version.ts` and the README badge together; `scripts/release-check.sh` and `tests/version.test.ts` prove it.
- The Claude Code version the README says the plugin is tested on is `CLAUDE_CODE_VERSION` in `.github/workflows/ci.yml`, kept equal in `.github/workflows/check.yml`; `scripts/release-check.sh` fails a README that differs.
- A release, in order:
  1. On `develop`: bump the version per the version-bump rule above and rename `## [Unreleased]` to `## [X.Y.Z] — {YYYY-MM-DD}`; every merge into `main` publishes, so a pre-release suffix becomes the real version here.
  2. `make release-check` passes, after `git fetch origin main`.
  3. Open the `develop → main` pull request; its `ci.yml` runs the same make targets, and `release` requires the version past `main`'s and a CHANGELOG section yielding notes.
  4. Merge once `ci` is green. The merge is the release: `publish.yml` tags it and publishes the GitHub release; no tag is pushed by hand.
- Semantic versioning: a fix is a patch; a new option or behaviour is a minor; a renamed or removed option is a major, and its CHANGELOG entry says how to migrate.
