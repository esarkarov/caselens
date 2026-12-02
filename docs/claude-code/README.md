# Claude Code environment

What this repository gives a Claude Code session, and what it doesn't. The working rules and the authority model are in the root [`CLAUDE.md`](../../CLAUDE.md). The proposal and its evidence are in the [audit](documentation-audit.md).

## Files

| Path                                       | Role                                                                  |
| ------------------------------------------ | --------------------------------------------------------------------- |
| `CLAUDE.md`                                | Rules for every session                                               |
| `apps/web/CLAUDE.md`, `apps/api/CLAUDE.md` | Rules loaded when Claude works in that app                            |
| `.claude/settings.json`                    | Permissions, hooks, bypass lock, git integration                      |
| `.claude/hooks/guard-shell.mjs`            | Checks `Bash`, `PowerShell` and `Monitor` commands before they run    |
| `.claude/hooks/guard-files.mjs`            | Checks `Read`, `Edit`, `Write` and `NotebookEdit` before they run     |
| `.claude/hooks/check-workspace.mjs`        | After a pnpm command, reports a release-age key in the workspace file |
| `.claude/hooks/{hook-io,shell-parser}.mjs` | Shared payload and path helpers; the shell parser                     |
| `.claude/agents/`                          | `code-reviewer`, `security-reviewer`: read and search only            |
| `.claude/skills/`                          | `phase-task`, `verify-change`, `commit-plan`, `gate-a-review`,        |
|                                            | `add-dependency`, `record-decision`                                   |

Personal settings go in `.claude/settings.local.json`, and personal instructions in `CLAUDE.local.md`. Both are ignored by git. A `CLAUDE.local.md` is loaded alongside these files.

## Start at the repository root

Open the repository root itself (in VS Code, the root folder; in a terminal, `cd` there before `claude`) and accept the trust dialog. Claude Code reads `.claude/settings.json` only from the folder it was started in, with no search in parent folders.

| What                                               | Started at the root | Started in a subfolder      |
| -------------------------------------------------- | ------------------- | --------------------------- |
| Permission rules, all three hooks, the bypass lock | Loaded              | **Not loaded**              |
| Empty attribution, no built-in git instructions    | Loaded              | **Not loaded**              |
| Root `CLAUDE.md`, project skills and subagents     | Loaded              | Loaded from parent folders  |
| Nested `CLAUDE.md` of an app                       | When Claude works   | Only for the folder started |
|                                                    | there               | in, and below it            |

A session in a subfolder therefore looks normal and has **no guards**: git writes, `.env` reads, edits to migrations and snapshots and release-age writes are not stopped by anything in this repository. Moving a session with `/cd` reads settings from the new folder, so it drops them too. A `cd` that Claude runs inside a command doesn't. Without accepted trust, an interactive session holds back hooks and `allow` rules.

The root `CLAUDE.md` tells Claude to say when it isn't at the root. That is an instruction, not a protection.

To check a session, run `/status`, `/hooks` and `/permissions`, or ask Claude to run `git guard-probe`. `guard-shell` must block it; without the guard, git only reports an unknown command.

### Recovering after a session started elsewhere

1. End the session. Don't copy `.claude/settings.json` into the subfolder.
2. Before undoing anything, look: `git status`, `git log --oneline -10`, `git diff pnpm-workspace.yaml`, and changes under `packages/db/migrations`, `__snapshots__` and `pnpm-lock.yaml`.
3. If a `.claude/settings.local.json` appeared in the subfolder (on Windows, approvals given with "don't ask again" are saved where the session started), read it, then delete it.
4. If a command printed or read a secret, treat it as exposed and rotate it. It is in the session transcript.
5. Start again at the root and run the check above.

## Permissions

- **Allowed without a prompt:** `git status`, `diff`, `log`, `show`, `ls-files`, `check-ignore`; `pnpm format:check`, `lint`, `typecheck`, `test`, `test --force`, `check:boundaries`, `build`, `test:integration`, `test:e2e`, `peers check`. The two database suites work in `caselens_test`, `caselens_migration_test` and `caselens_e2e` on the configured server, reset only the last two, and create or update the application role there as `db:migrate` does.
- **Ask:** adding, removing, updating or `dlx`-running packages; `db:reset` and `db:migrate`; `docker compose down` and `exec`, volume removal; `psql`, `dropdb`, `pg_restore`; `rm`, `Remove-Item`; network downloads.
- **Denied:** git commands that write, `fetch` included; `Invoke-Expression`; reading the usual `.env` file names; editing the lockfile, migration metadata and snapshots.
- **Bypass mode is disabled.** Auto mode stays available. There a classifier decides calls that no rule matches, while `ask` rules and a hook's "ask" still prompt.

Rules match command text, so they miss other spellings such as `git -C . push`. The hooks are what covers those.

## Git integration

`includeGitInstructions` is `false`. Claude Code therefore adds neither its built-in commit and pull request instructions nor **the git status snapshot** it would otherwise read when a conversation starts: a session doesn't know the branch, the changed files or recent commits until it runs `git status` or `git log`. The root `CLAUDE.md` asks it to. `attribution` is empty, so no co-author trailer, pull request text or session link is added.

## Hooks

Each hook is a Node script that reads the payload Claude Code sends on standard input. None reads environment variables. Besides the payload, `guard-files` asks git whether a migration is committed, `guard-shell` checks whether a `cd` target exists, and `check-workspace` reads `pnpm-workspace.yaml`.

**A guard that can't decide blocks.** An unreadable payload, a command it can't parse or a crash exits 2, which blocks the call. A missing script or a timeout blocks through `onFailure` (Claude Code 2.1.295 or later; earlier versions let the call through).

### `guard-shell`

It splits a command into the commands it would run, including those inside substitutions, `cmd /c`, `bash -c`, `powershell -Command` and `pnpm exec`. Quoted text and heredoc bodies are data unless something runs them.

| Blocked                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------- |
| Git other than `blame`, `branch` (listing), `cat-file`, `check-attr`, `check-ignore`, `describe`, `diff`, `grep`,   |
| `help`, `log`, `ls-files`, `ls-tree`, `merge-base`, `name-rev`, `rev-list`, `rev-parse`, `shortlog`, `show`,        |
| `status`, `version`; also `git -c`, `--git-dir`, `--output` and `GIT_` variables                                    |
| A program name, shell command string or recursive delete target that can't be determined; encoded commands; aliases |
| Naming a `.env` file other than `.env.example` as something to read; `docker compose config`                        |
| Recursively deleting the repository or a parent of it, `.git`, a home or drive root, a bare wildcard or `..`        |
| Piping a download, or any text, into a shell; `Invoke-Expression`                                                   |
| Release-age overrides; `npm`, `yarn` or `bun` installs; `drizzle-kit push`, `migrate`, `drop`                       |
| A database URL or client host that isn't this machine; a `db:` script with `NODE_ENV=production`                    |

| Asks                                                                                                |
| --------------------------------------------------------------------------------------------------- |
| `pnpm add`, `up` or `install` with `name@version` or a tag, every time; `pnpm remove`, `dlx`; `npx` |
| `db:reset`, `db:migrate` in any spelling, their script files, database clients, volume removal      |
| Other recursive deletes outside build outputs and the scratch directory                             |
| Overwriting or removing a `.env` file outside the scratch directory                                 |
| Reading or copying a file whose name is held in a variable                                          |
| Snapshot updates; `gh` commands that can write                                                      |

### `guard-files`

| Target                                                                                                | Decision |
| ----------------------------------------------------------------------------------------------------- | -------- |
| `.env` files other than `.env.example`, read or write                                                 | Block    |
| `pnpm-lock.yaml`, migration `meta/`, snapshots, committed migration SQL                               | Block    |
| `pnpm-workspace.yaml` gaining a release-age key                                                       | Block    |
| Other migration or workspace-file writes; existing ADRs; the public `index.ts` of the Gate A packages | Ask      |
| Boundary, lint, repository-test, CI, Git hook, commitlint, lint-staged and Gitleaks configuration     | Ask      |
| `.claude/settings*.json` and `.claude/hooks/`                                                         | Ask      |

## What the guards don't catch

The guards stop ordinary mistakes. They are not a security boundary, and Windows has no sandbox for these shells.

- Anything a script does once it runs: a file Claude writes and executes, a `package.json` script, or inline code that assembles its calls.
- A `.env` file read without being named: a recursive search, a wildcard that doesn't start with a dot, a path built from several variables or inside a .NET expression.
- A database URL that comes from `.env` or the inherited environment.
- **Shell writes to protected files** other than `.env` and `pnpm-workspace.yaml`. For example, `sed -i` on a committed migration is not stopped by a hook. The `Edit` deny rules cover only the lockfile, migration metadata and snapshots, and only for commands Claude Code recognizes.
- Aliases and functions from your shell profile, and programs the guards don't know.
- Sessions started elsewhere, untrusted folders, and sessions with hooks disabled.

## When a guard is wrong or broken

Because the guards fail closed, a bug can block every shell or file call. Edit the script in your own editor, or put `{ "disableAllHooks": true }` in `.claude/settings.local.json`, fix it, and remove that line again. Permission rules still apply while hooks are off.

Every guard change needs a payload row in `tests/repo/src/claude-hooks.test.ts` (part of `pnpm test`). Show that the row fails without the change.

## Live checks

The scenarios in the [audit, section D.7](documentation-audit.md#d7-validation-plan) need an interactive session: run each in a fresh session at the repository root.
