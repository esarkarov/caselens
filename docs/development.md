# Development guide

How to work in this repository day to day: setup, commands, Git hooks, commit messages and secret scanning. Running the services is covered by the [runbook](runbook.md), and CI by the [CI guide](ci-cd.md).

## Requirements

- Node.js: the version in [`.node-version`](../.node-version) (the 26 line).
- pnpm: the version in `packageManager` in [`package.json`](../package.json).
- Git 2.32 or later (required by lint-staged).
- Docker, for PostgreSQL.
- Optional: [Gitleaks](https://github.com/gitleaks/gitleaks#installing) for the local secret scan. On Windows `winget install Gitleaks.Gitleaks`, on macOS `brew install gitleaks`.

## Install

```sh
pnpm install
```

`pnpm install` runs the `prepare` script, which activates the Git hooks by setting `core.hooksPath` to `.husky/_` in this clone's Git config. It does nothing when `CI=true`, `NODE_ENV=production` or `HUSKY=0`.

To deactivate the hooks, run `git config --unset core.hooksPath`. A later `pnpm install` that runs `prepare` activates them again unless `HUSKY=0` is set.

If `pnpm install` reports that everything is up to date and runs no script, activate the hooks with `pnpm run prepare`.

## Daily commands

| Command                           | Use                                      |
| --------------------------------- | ---------------------------------------- |
| `pnpm dev`                        | Run web and API                          |
| `pnpm format` / `pnpm lint:fix`   | Fix formatting / fix what ESLint can fix |
| `pnpm format:check` / `pnpm lint` | The checks CI runs                       |
| `pnpm typecheck`                  | Type check everything                    |
| `pnpm test` / `pnpm test:watch`   | Unit tests once / in watch mode          |
| `pnpm test:integration`           | API suites against PostgreSQL            |
| `pnpm check:boundaries`           | Architecture rules                       |
| `pnpm clean`                      | Remove build outputs and caches          |

The full list is in the [README](../README.md#root-scripts).

## Git hooks

| Hook         | Runs                                                                 | Typical time on Windows                         |
| ------------ | -------------------------------------------------------------------- | ----------------------------------------------- |
| `pre-commit` | [lint-staged](../lint-staged.config.js), then a staged Gitleaks scan | About 7 s without code, 10–17 s with TypeScript |
| `commit-msg` | [commitlint](../commitlint.config.js)                                | About 2 s                                       |

Type-aware ESLint accounts for most of the time on TypeScript changes. There is no pre-push hook: tests, type checks, boundary checks and the build run in CI.

lint-staged works on staged files only:

- `ts`, `tsx`, `mts`, `cts`, `js`, `mjs`, `cjs`: `eslint --fix`, then `prettier --write`.
- `json`, `md`, `yml`, `yaml`, `css`: `prettier --write`.
- Never touched: `__snapshots__` folders, `*.snap`, `migrations` folders, `pnpm-lock.yaml` and build output.

Fixes are added to the commit. If a task fails, lint-staged restores your files to their earlier state and the commit stops.

The Gitleaks step is skipped, with a message, when the `gitleaks` binary is not installed. CI scans regardless.

### When a hook fails

- **ESLint error:** fix the reported line, `git add` the file and commit again. `pnpm lint:fix` applies the automatic fixes across the repository.
- **commitlint error:** the message names the rule. Your text is in `.git/COMMIT_EDITMSG`.
- **Gitleaks finding:** see [Findings](#findings).
- **`command not found` or missing modules:** run `pnpm install`. Git GUIs that do not load your shell profile may not find `pnpm`; set `PATH` in `~/.config/husky/init.sh` ([Husky how-to](https://typicode.github.io/husky/how-to.html)).

### Bypassing hooks

Only in an emergency: `git commit --no-verify`, or `HUSKY=0` for one command. This also skips the local secret scan. CI still scans after the push, but by then a secret has left your machine and must be rotated.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`.

- **Types:** `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`, `style`.
- **Scope:** optional. Known scopes: `agent`, `api`, `boundaries`, `catalog`, `config`, `contracts`, `db`, `deps`, `deps-dev`, `e2e`, `evals`, `fixtures`, `renderer`, `web`. An unknown scope is a warning, not an error. Add new scopes in [`commitlint.config.js`](../commitlint.config.js).
- **Header:** at most 72 characters, subject not capitalised, no final period.
- **Breaking change:** `type!: subject`, or a `BREAKING CHANGE:` footer.
- **Body and footers:** no line-length limit, so URLs and trailers such as `Co-Authored-By:` are fine.

commitlint runs only in the local hook. CI does not check messages, so Dependabot headers longer than 72 characters are not rejected.

## Formatting and linting

- Prettier settings live in [`packages/config/prettier`](../packages/config/prettier/index.js); [`.prettierignore`](../.prettierignore) protects generated files.
- [`.editorconfig`](../.editorconfig) and [`.gitattributes`](../.gitattributes) keep line endings LF on every platform. A clone made before `.gitattributes` existed may still hold CRLF files; run `pnpm format` or clone again.
- ESLint rules live in [`packages/config/eslint`](../packages/config/eslint/index.js). Import boundaries are enforced there and by dependency-cruiser.
- VS Code is not required and the repository ships no editor settings.

## Secret scanning

[`.gitleaks.toml`](../.gitleaks.toml) extends the default Gitleaks rules and has no allowlist.

```sh
gitleaks git --staged --redact --no-banner   # what you are about to commit
gitleaks git --redact --no-banner            # the whole history
```

Without the binary, use the image CI uses. Take the exact reference from `GITLEAKS_IMAGE` in [`secret-scan.yml`](../.github/workflows/secret-scan.yml):

```sh
docker run --rm -e GIT_CONFIG_COUNT=1 -e GIT_CONFIG_KEY_0=safe.directory -e GIT_CONFIG_VALUE_0=/repo \
  -v "$PWD:/repo:ro" <GITLEAKS_IMAGE> git --redact --no-banner /repo
```

In Git Bash, prefix the command with `MSYS_NO_PATHCONV=1`. In PowerShell, write it on one line and use `${PWD}`.

### Findings

1. **A real secret:** rotate or revoke it first. Deleting the file or the line does not remove it from Git history, and anyone with a clone or the pushed commit can still read it. Then remove it from the code.
2. **A false positive:** add the narrowest possible exception, a `[[allowlists]]` entry in `.gitleaks.toml` with `condition = "AND"`, an exact `paths` entry and a `regexes` entry for the value, and a `description` saying why. Never allowlist a whole folder or rule.

### Upgrading the scanner

Dependabot does not track the image in the workflow. To upgrade, change the version and digest in `GITLEAKS_IMAGE` together (`docker buildx imagetools inspect ghcr.io/gitleaks/gitleaks:<version>`).
