# Hooks and permissions

What `.claude/settings.json` allows, asks about and refuses, and what each hook does. Claude Code reads that file only from the folder it was started in ([environment guide](README.md#start-at-the-repository-root)). Hooks and permission rules also apply to calls made by subagents.

## Permissions

- **Allowed without a prompt:** `git status`, `diff`, `log`, `show`, `ls-files`, `check-ignore`; `pnpm format:check`, `lint`, `typecheck`, `test`, `test --force`, `check:boundaries`, `build`, `test:integration`, `test:e2e`, `peers check`. The two database suites work in `caselens_test`, `caselens_migration_test` and `caselens_e2e` on the configured server, reset only the last two, and create or update the application role there as `db:migrate` does.
- **Ask:** adding, removing, updating or `dlx`-running packages; `db:reset` and `db:migrate`; `docker compose down` and `exec`, volume removal; `psql`, `dropdb`, `pg_restore`; `rm`, `Remove-Item`; network downloads.
- **Denied:** git commands that write, `fetch` included; `Invoke-Expression`; reading the usual `.env` file names; editing the lockfile, migration metadata and snapshots.
- **Bypass mode is disabled.** Auto mode stays available. There a classifier decides calls that no rule matches, while `ask` rules and a hook's "ask" still prompt.

Rules match command text, so they miss other spellings such as `git -C . push`. The hooks are what covers those.

Agents narrow their own tools: `software-architect`, `code-reviewer` and `security-engineer` get `Read`, `Grep` and `Glob` only. No skill grants permissions, and the settings define no environment variables.

## Git integration

`includeGitInstructions` is `false`. Claude Code therefore adds neither its built-in commit and pull request instructions nor **the git status snapshot** it would otherwise read when a conversation starts. The `session-context` hook reports the branch and the number of changed paths; for anything more, a session runs `git status` or `git log`. `attribution` is empty, so no co-author trailer, pull request text or session link is added.

## Hooks

Each hook is a Node script that reads the payload Claude Code sends on standard input. None reads environment variables.

| Event                | Matcher                           | Script                    | Effect                                              |
| -------------------- | --------------------------------- | ------------------------- | --------------------------------------------------- |
| `SessionStart`       | `startup\|resume\|clear\|compact` | `session-context.mjs`     | Adds a short orientation to the context             |
| `PreToolUse`         | `Bash\|PowerShell`                | `guard-shell.mjs`         | Blocks or asks. Also applies to `Monitor` commands  |
| `PreToolUse`         | `Edit\|Write\|NotebookEdit\|Read` | `guard-files.mjs`         | Blocks or asks                                      |
| `PostToolUse`        | `Edit\|Write`                     | `format-edited.mjs`       | Formats the edited file with Prettier               |
| `PostToolUse`        | `Edit\|Write`                     | `validation-reminder.mjs` | Notes that code changed                             |
| `PostToolUse`        | `Bash\|PowerShell`                | `check-workspace.mjs`     | Reports a release-age key in `pnpm-workspace.yaml`  |
| `PostToolUse`        | `Bash\|PowerShell`                | `validation-reminder.mjs` | Notes that a check ran                              |
| `PostToolUseFailure` | `Bash\|PowerShell`                | both of the above         | The same, for a command that failed                 |
| `Stop`               | none                              | `validation-reminder.mjs` | Reminds once that changed code has not been checked |

`hook-io.mjs` holds the shared payload and path helpers, and `shell-parser.mjs` the parser of `guard-shell`.

### `session-context`

At most 2000 characters: the workspaces, the root scripts by name, the git branch and the number of changed paths, and where the conventions and documents are. It reads folder names, `package.json` script names and `git status`; it prints no file contents and no changed file names. If it fails, the session starts without it.

### `format-edited`

After a successful `Edit` or `Write`, it formats that one file with the repository's Prettier and configuration, and tells Claude to read it again. It leaves alone: anything outside the repository, paths in `.prettierignore` or `.gitignore`, `node_modules`, migrations, snapshots, the lockfile, `.env*` files, other file types (it formats `.cjs`, `.css`, `.js`, `.json`, `.md`, `.mjs`, `.ts`, `.tsx`, `.yaml`, `.yml`) and files over 200,000 bytes. It never fails a call. Files changed by a shell command are not formatted; `pnpm format:check` and the Git hook still cover them.

### `validation-reminder`

It appends one word per event to `caselens-validation.log` in the session scratchpad: an edit of a code or configuration file, or a run of `pnpm build`, `check:boundaries`, `eslint`, `lint`, `test`, `test:integration`, `test:e2e`, `tsc`, `typecheck` or `vitest`. A failed run counts: its output is already in front of Claude. At `Stop`, if code was edited since the last check, it adds one note, which makes Claude take one more turn to run a check or to say what is unverified. It runs no check itself, never blocks, reminds once per batch of edits, and stays silent while Claude is already continuing from a stop hook, while background tasks run, or when there is no scratchpad.

It doesn't know whether the check that ran covers the change.

### Events not used

- `UserPromptSubmit`: it runs before every prompt and holds the model back until it finishes, and whatever it adds repeats what `CLAUDE.md` already carries.
- `SessionEnd`: it can't tell Claude anything, it has a short time budget, and nothing here needs cleaning up.

## The guards

**A guard that can't decide blocks.** An unreadable payload, a command it can't parse or a crash exits 2, which blocks the call. A missing script or a timeout blocks through `onFailure` (Claude Code 2.1.295 or later; earlier versions let the call through). Besides the payload, `guard-files` asks git whether a migration is committed (5 seconds; a slower or failed answer blocks; the tests pass a longer time with `--git-timeout-ms=`, and a value that is not a positive whole number blocks), `guard-shell` checks whether a `cd` target exists, and `check-workspace` reads `pnpm-workspace.yaml`. The other hooks never block.

### `guard-shell`

It splits a command into the commands it would run, including those inside substitutions, `cmd /c`, `bash -c`, `powershell -Command` and `pnpm exec`. Quoted text and heredoc bodies are data unless something runs them.

| Blocked                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------- |
| Git other than `blame`, `branch` (listing), `cat-file`, `check-attr`, `check-ignore`, `describe`, `diff`, `grep`,   |
| `help`, `log`, `ls-files`, `ls-tree`, `merge-base`, `name-rev`, `rev-list`, `rev-parse`, `shortlog`, `show`,        |
| `status`, `version`; also `git -c`, `--git-dir`, `--output` and `GIT_` variables                                    |
| A program name, shell command string or recursive delete target that can't be determined; encoded commands; aliases |
| Naming a `.env` file other than `.env.example` as something to read; `docker compose config`                        |
| Creating, overwriting, appending to, moving or deleting a `.env` file, in any folder and chain; one form is allowed |
| Recursively deleting the repository or a parent of it, `.git`, a home or drive root, a bare wildcard or `..`        |
| Piping a download, or any text, into a shell; `Invoke-Expression`                                                   |
| Release-age overrides; `npm`, `yarn` or `bun` installs; `drizzle-kit push`, `migrate`, `drop`                       |
| A database URL or client host that isn't this machine; a `db:` script with `NODE_ENV=production`                    |

| Asks                                                                                                |
| --------------------------------------------------------------------------------------------------- |
| `pnpm add`, `up` or `install` with `name@version` or a tag, every time; `pnpm remove`, `dlx`; `npx` |
| `db:reset`, `db:migrate` in any spelling, their script files, database clients, volume removal      |
| Other recursive deletes outside build outputs and the scratch directory                             |
| Reading or copying a file whose name is held in a variable                                          |
| Snapshot updates; `gh` commands that can write                                                      |

**One `git archive` form is allowed** ([ADR 0014](../adr/0014-phase-7-security-observability.md), D12), so a slice can check each earlier commit on its own: `git archive <commit sha> | tar -x -C <directory>` (also `-xf -` or `--directory=`) or `git archive --output=<file> <commit sha>` (also `-o`), where the directory or file is inside the session scratchpad and contains no `..`, the commit is a written-out hexadecimal sha of 7 to 40 characters, `--format=tar` is the only other option, and the pipeline is the whole command line. Everything else is denied: `HEAD` or a path after the commit, `--remote`, `--exec`, `--prefix`, `--add-file`, a redirect, a git option before `archive`, a wrapper such as `sudo` or `pnpm exec`, a substitution or a variable, another command chained before or after, a nested shell, other `tar` options and a second `-C`. Install, typecheck and test the extracted copy in separate commands.

**One form writes a `.env` file** (since 2026-12-25), for a clean copy: `cp "<folder>/.env.example" "<folder>/.env"` in Bash, as the whole command. Both paths are quoted and name the same existing folder by its full path, without `..`, a variable or a wildcard, and the folder is outside this repository, also after links are followed. Everything else is refused, and the refusal names this form. The reason is an accident: a `cd` into a clean copy failed, the chain went on, and `cp .env.example .env` replaced the owner's own file. A relative path is never safe, because it depends on where the shell stands. A name such as `.env` is also refused as the value of a variable, because the guard can't follow it from there. The first setup of a clone (`README.md`, runbook) is a command for a person, not for a session.

### `guard-files`

| Target                                                                                                | Decision |
| ----------------------------------------------------------------------------------------------------- | -------- |
| `.env` files other than `.env.example`, read or write                                                 | Block    |
| `pnpm-lock.yaml`, migration `meta/`, snapshots, committed migration SQL                               | Block    |
| `pnpm-workspace.yaml` gaining a release-age key                                                       | Block    |
| Other migration or workspace-file writes; existing ADRs; the public `index.ts` of the Gate A packages | Ask      |
| Boundary, lint, repository-test, CI, Git hook, commitlint, lint-staged and Gitleaks configuration     | Ask      |
| `.claude/settings*.json` and `.claude/hooks/`                                                         | Ask      |
| `.claude/agents/`, `.claude/skills/` and every `CLAUDE.md`, which steer later sessions                | Ask      |

## What the guards don't catch

The guards stop ordinary mistakes. They are not a security boundary, and Windows has no sandbox for these shells.

- Anything a script does once it runs: a file Claude writes and executes, a `package.json` script, or inline code that assembles its calls.
- A `.env` file read without being named: a recursive search, a wildcard that doesn't start with a dot, a path built from several variables or inside a .NET expression.
- A `.env` file written without being named: a folder copied or unpacked over the repository, a bare `*` in PowerShell or `cmd`, a name put together from parts.
- A database URL that comes from `.env` or the inherited environment.
- **Shell writes to protected files** other than `.env` and `pnpm-workspace.yaml`. For example, `sed -i` on a committed migration or on a skill is not stopped by a hook. The `Edit` deny rules cover only the lockfile, migration metadata and snapshots, and only for commands Claude Code recognizes.
- Aliases and functions from your shell profile, and programs the guards don't know.
- Sessions started elsewhere, untrusted folders, and sessions with hooks disabled.

## Changing them

A change to settings or a hook is the owner's decision, and `guard-files` asks before the edit. Claude Code reloads the settings while a session runs, so a change takes effect at once.

Every guard change needs a payload row in `tests/repo/src/claude-hooks.test.ts`; the other hooks are covered by `tests/repo/src/claude-session-hooks.test.ts` (both part of `pnpm test`). Show that the row fails without the change.

Because the guards fail closed, a bug can block every shell or file call. Edit the script in your own editor, or put `{ "disableAllHooks": true }` in `.claude/settings.local.json`, fix it, and remove that line again. Permission rules still apply while hooks are off.
