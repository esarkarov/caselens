# CI, dependency automation and CD readiness

Status: CI and Dependabot are configured in the repository. Deployment is Phase 8 and has no provider yet, so the CD part of this guide is a design only: there are no deploy workflows, environments or secrets.

Nothing below has run on GitHub at the time of writing. Everything was checked locally on Windows. The [post-push checklist](#post-push-checklist) lists what only GitHub can prove.

## Workflows

| File                                                           | Triggers                                                                               | Jobs (check names)                                  | Permissions                                              |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------- |
| [`ci.yml`](../.github/workflows/ci.yml)                        | `pull_request`, `push` to `main`, `workflow_dispatch`                                  | `Verify` → `E2E smoke (Chromium)` → **`CI result`** | `contents: read` (workflow); `{}` (none) for `CI result` |
| [`audit.yml`](../.github/workflows/audit.yml)                  | Mondays 06:00 UTC, `push` to `main` that changes `pnpm-lock.yaml`, `workflow_dispatch` | `pnpm audit (warning only)`                         | `contents: read`                                         |
| [`dependabot.yml`](../.github/dependabot.yml) (not a workflow) | Mondays 06:00 UTC                                                                      | —                                                   | —                                                        |

### `ci.yml`

- **Verify** (Ubuntu 24.04, PostgreSQL 18 service container, 20 min): release-age guard → `pnpm install --frozen-lockfile` → tree-unchanged guard → `format:check` → `lint` → `typecheck` → `test` → `check:boundaries` → `cp .env.example .env` → `db:migrate` → `test:integration` → `build` → tree-unchanged guard → job summary (tool versions).
- **E2E smoke (Chromium)** runs after Verify: install → `.env` → `pnpm e2e:install-browsers --with-deps` → `pnpm test:e2e`. On failure it uploads the `playwright-report` artifact (`tests/e2e/playwright-report` and `tests/e2e/test-results`, which hold traces and failure screenshots), kept 7 days.
- **CI result** is the single check to require. It runs with `if: always()` and fails unless Verify and E2E both report `success`. A skipped or cancelled job therefore fails it; a skipped required check would otherwise count as passing.
- **Guards.** Verify fails when `pnpm-workspace.yaml` sets `minimumReleaseAge` or `minimumReleaseAgeExclude`, because the pnpm default (24 h) must stay on (ADR 0004, ADR 0009). It also fails when install or any later step leaves modified or untracked, unignored files.
- **Concurrency.** A new push to a pull-request branch cancels the older run. Runs on `main` are never cancelled, so every commit on `main` gets a result.
- **Actions** are pinned to full commit SHAs with the version in a trailing comment. Each SHA was checked against its tag in the official repository with `git ls-remote`. Dependabot updates them.
- **Caching.** Only the pnpm store is cached (`actions/setup-node` with `cache: pnpm`). There is deliberately no Turborepo cache: a restored cache replays test results instead of running them. There is no Playwright browser cache either, because [Playwright's CI guide](https://playwright.dev/docs/ci) says restoring it takes about as long as downloading. Measure on GitHub before changing this: if a cache-hit install takes over 60 s, or Verify takes over 10 minutes, revisit it.
- **Secrets.** None. The database credentials and `.env` values are the dummy local-development values from `.env.example`. Pull requests from Dependabot get a read-only token and no secrets, and this workflow needs neither.

### `audit.yml` (warning only)

It runs `pnpm audit --json` against the lockfile (no install), lists each advisory in the job summary, and adds a warning annotation for each one. The job succeeds whatever it finds. It is not a required check.

**Switch to blocking** after [F2](#known-gaps) is patched: in `audit.yml`, change `AUDIT_FAIL_LEVEL: none` to `AUDIT_FAIL_LEVEL: high`. The last step then runs `pnpm audit --audit-level=high` and fails the job on high or critical advisories. GitHub's default notifications report a failed scheduled run.

## Known gaps

| ID     | Gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Mitigation                                                                                                                  |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| **F1** | pnpm 12 writes `pnpm-lock.yaml` as two YAML documents when `packageManager` pins pnpm (here: `---` at lines 1 and 204). [GitHub's docs](https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories): the dependency graph "does not detect the dependencies in that file". So there are **no Dependabot alerts or security updates for npm packages**, and dependency review would see no npm changes. Dependabot version updates still work. | `audit.yml`. Dependency review is not installed. Re-check the GitHub docs and the repository's dependency graph each phase. |
| **F2** | `pnpm audit` on 2026-12-01: **critical** `cross-spawn` 7.0.6 (via `eslint`; [GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)) and **moderate** `esbuild` 0.18.20 (via `drizzle-kit` → `@esbuild-kit/*`; [GHSA-67mh-4wv8-2f99](https://github.com/advisories/GHSA-67mh-4wv8-2f99)). Both are development tooling, not shipped code.                                                                                                                                                      | Not fixed yet; this needs dependency version changes. Then flip `AUDIT_FAIL_LEVEL`.                                         |
| F5     | `engines.pnpm` is exactly `12.23.0` and `engineStrict: true`. If Dependabot's bundled pnpm is a different 12.x, its npm runs may fail with an unsupported-engine error (open dependabot-core PRs #17054 and #17055).                                                                                                                                                                                                                                                                                            | See [Dependabot fallback](#fallback-when-dependabot-npm-runs-fail).                                                         |
| F7     | The PRD asks for a migrations CI job that applies "from empty **and from the previous release**". CI only migrates from empty.                                                                                                                                                                                                                                                                                                                                                                                  | Phase 8, once a release tag exists (see [Releases](#releases)).                                                             |

### End-to-end tests: what changes later

- **Phase 5:** e2e must run against a production build (`pnpm build`, then `next start` and `node dist/main.js`), not `next dev`. Streaming and buffering behave differently in dev (ADR 0009). Change `webServer` in `tests/e2e/playwright.config.ts` and keep CI's `pnpm test:e2e` command.
- **Once e2e covers sign-in:** the E2E job needs the same PostgreSQL service container as Verify, plus `pnpm db:migrate` and `pnpm db:seed`. Today it needs no database: `healthz` doesn't touch it, and the API's connection pool is lazy.

## Dependabot

Configuration: [`.github/dependabot.yml`](../.github/dependabot.yml), checked against the [published schema](https://json.schemastore.org/dependabot-2.0.json). Reference: [Dependabot options](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/dependabot-options-reference).

| Setting       | npm (`directory: /`, the pnpm workspace root)                                                                                                                                        | github-actions (`directory: /`)                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| Schedule      | Weekly, Monday 06:00 UTC                                                                                                                                                             | Same                                                 |
| Open PR limit | 5                                                                                                                                                                                    | 3                                                    |
| Grouping      | `npm-production` and `npm-development`: minor and patch only. **Majors are individual PRs.** `ai` and `@ai-sdk/*` are left out of the groups, so every update to them is its own PR. | `github-actions`: minor and patch; majors individual |
| Cooldown      | 3 days (7 for majors), longer than pnpm's 24-hour `minimumReleaseAge` gate, so Dependabot never proposes a version pnpm would reject                                                 | 3 days                                               |
| Versions      | `versioning-strategy: increase`, which keeps exact pins exact. The exact-pin test in `tests/repo` fails CI if a range ever appears.                                                  | Updates the SHA and the `# vX.Y.Z` comment           |
| Ignored       | `typescript >=6.1.0` (typescript-eslint supports `<6.1.0`, ADR 0004); `@types/node` majors (Node 26 runtime); `@caselens/*` (workspace packages)                                     | —                                                    |
| Commits       | `chore(deps): …` / `chore(deps-dev): …`                                                                                                                                              | `ci(deps): …`                                        |

- **No auto-merge.** Review each PR, wait for **CI result**, then merge.
- **Majors of framework-level packages need manual review:** Next.js, React, Tailwind CSS, TanStack Query, Axios, Drizzle, Zod and the AI SDK. Follow ADR 0004: read the changelog, run `pnpm peers check` and the full verify sequence.
- **No Docker ecosystem.** There are no Dockerfiles. The only image tag (`postgres:18-alpine` in `docker-compose.yml` and as the `ci.yml` service) can only move by a major version, which ADR 0004 holds until PostgreSQL 19.1. Update both places by hand. Revisit when Phase 8 adds Dockerfiles.
- **When a hold lifts** (for example typescript-eslint supports TypeScript 6.1+), delete its `ignore` entry in the same commit as the upgrade.

### Fallback when Dependabot npm runs fail

Check _Insights → Dependency graph → Dependabot_ (the "last checked" status and its log). If npm runs fail (for example the F5 engine error), keep the github-actions updates and, until Dependabot is fixed, review npm dependencies **monthly** by hand:

```sh
pnpm outdated --recursive          # what is behind
pnpm audit                         # known advisories
# upgrade deliberately, one package or group at a time, exact versions only:
pnpm up --recursive <pkg>@<version>
pnpm peers check
git diff pnpm-workspace.yaml       # must be empty: no minimumReleaseAgeExclude entry (ADR 0009)
```

Then run the full verify sequence (runbook, "Verify everything").

## Manual GitHub settings checklist

None of these is set by any file in this repository. Visibility and plan decide what's available (see the linked docs).

| ✓   | ID     | Setting                                                                                                                                                                                                                                                                                                                                                                                                                                | Availability                                                                                                                                                                                                           |
| --- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ☐   | —      | _Settings → Actions → General → Workflow permissions_: **Read repository contents and packages permissions**. Leave "Allow GitHub Actions to create and approve pull requests" off.                                                                                                                                                                                                                                                    | All repositories                                                                                                                                                                                                       |
| ☐   | **S1** | _Settings → Advanced Security → Code scanning → CodeQL analysis → Set up → **Default**_. Languages: JavaScript/TypeScript and GitHub Actions. Don't add a CodeQL workflow file: default setup turns off advanced-setup workflows ([docs](https://docs.github.com/en/code-security/code-scanning/enabling-code-scanning/configuring-default-setup-for-code-scanning)).                                                                  | **Depends on visibility and plan.** Public: free. Private: needs GitHub Code Security on a Team or Enterprise plan.                                                                                                    |
| ☐   | **S2** | _Settings → Advanced Security_: **Secret scanning** and **Push protection** on.                                                                                                                                                                                                                                                                                                                                                        | **Depends on visibility and plan.** Public: free. Private: needs GitHub Secret Protection on Team or Enterprise ([docs](https://docs.github.com/en/code-security/secret-scanning/introduction/about-secret-scanning)). |
| ☐   | **S3** | _Settings → Advanced Security_: **Dependency graph**, **Dependabot alerts** and **Dependabot security updates** on. Version updates come from `dependabot.yml`. Because of F1, alerts and security PRs cover GitHub Actions only, not npm packages.                                                                                                                                                                                    | All repositories                                                                                                                                                                                                       |
| ☐   | **B1** | _Settings → Rules → Rulesets → New branch ruleset_. Name `main`, enforcement **Active**, target the default branch. Rules: **Restrict deletions**, **Block force pushes**, **Require status checks to pass** with the check **`CI result`** (source: GitHub Actions; leave "require branches to be up to date" off). Bypass list: **Repository admin**, mode **Always allow**. Don't add "Require a pull request" or required reviews. | **Depends on visibility and plan.** Check that _Rulesets_ is offered for your repository; if not, use classic branch protection with the same rules.                                                                   |
| ☐   | **B2** | Releases: see [Releases](#releases). Nothing to configure.                                                                                                                                                                                                                                                                                                                                                                             | —                                                                                                                                                                                                                      |

**What B1 means for direct pushes.** Status checks run after a push, so a direct push to `main` can never have passed them yet. As a repository admin you bypass the rule: the push succeeds and GitHub reports the bypass. In practice the required check gates merging Dependabot pull requests, and the deletion and force-push rules protect history. Look at **CI result** after every push. Dependency review (S4) is not used (F1).

## Releases

- No GitFlow and no release automation. `main` is the only long-lived branch.
- At each phase gate, create an annotated tag on the commit where **CI result** is green: `git tag -a v0.<phase>.0 -m "Phase <phase>: <gate>"`, then `git push origin v0.<phase>.0`. Optionally create a GitHub Release from the tag by hand.
- Tags give the Phase 8 migration test (F7) its "previous release" and give deployments a rollback point.

## Troubleshooting failed workflows

| Symptom                                                     | What to do                                                                                                                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CI result** failed                                        | Read its summary: it lists which job failed. Open that job. Every job writes a summary at the top of the run page.                                                                                                   |
| `minimumReleaseAge or minimumReleaseAgeExclude is set`      | `pnpm add` wrote an exclusion for a too-new release. Remove the entry, then pin an older version (ADR 0009).                                                                                                         |
| `pnpm install changed tracked or unignored files`           | `package.json` and `pnpm-lock.yaml` disagree. Run `pnpm install` locally and commit the lockfile. `ERR_PNPM_OUTDATED_LOCKFILE` is the same cause.                                                                    |
| `A CI step changed tracked or unignored files`              | A step regenerated a tracked file or created a new one (the log lists it). Commit it or add it to `.gitignore`.                                                                                                      |
| `ERR_PNPM_UNSUPPORTED_ENGINE`                               | `.node-version` and `engines`, or `packageManager` and `engines.pnpm`, disagree.                                                                                                                                     |
| Migrations or integration tests fail with connection errors | The service container wasn't healthy. Look for "Initialize containers" in the job log. Rerun once; if it repeats, check the image tag.                                                                               |
| E2E failed                                                  | Download the `playwright-report` artifact. Open `playwright-report/index.html`, or `pnpm --filter @caselens/e2e exec playwright show-trace <path>/trace.zip`. Screenshots sit next to the traces in `test-results/`. |
| A run shows **Cancelled** on a pull-request branch          | A newer push superseded it (expected). Runs on `main` are never cancelled.                                                                                                                                           |
| Need a rerun without a push                                 | _Actions → CI → Run workflow_ (`workflow_dispatch`), or "Re-run jobs" on the run.                                                                                                                                    |
| Audit summary says "produced no JSON"                       | The npm registry advisory endpoint failed. Rerun later. The job still succeeds.                                                                                                                                      |
| A Dependabot PR is red only on **CI result**                | A needed job was skipped or cancelled. Rerun all jobs.                                                                                                                                                               |
| Scheduled audit stopped running                             | GitHub turns off scheduled workflows in public repositories after 60 days without activity. Re-enable it under _Actions_.                                                                                            |

## Post-push checklist

What only GitHub can prove: the Ubuntu runner results, resolution of the pinned actions, Dependabot parsing and PRs, CodeQL, secret scanning and the ruleset.

1. _Actions → CI_: the push run shows **Verify**, **E2E smoke (Chromium)** and **CI result**, all green. Record the duration of each job and of the "Install dependencies" step (for the [caching](#ciyml) decision).
2. Each job summary renders: Verify lists the tool versions; CI result shows the table.
3. _Actions → Dependency audit → Run workflow_: it succeeds and its summary lists the F2 advisories.
4. _Insights → Dependency graph → Dependabot_: both entries (npm `/`, github-actions `/`) show a recent "last checked" time with no errors. If npm fails, use the [fallback](#fallback-when-dependabot-npm-runs-fail).
5. On the first Dependabot npm PR, check that the versions stay exact, the title starts `chore(deps)` or `chore(deps-dev)`, and CI result runs. On the first actions PR, check that the SHA **and** the `# vX.Y.Z` comment changed.
6. After S1: _Security → Code scanning_ shows a completed CodeQL analysis.
7. After B1: the ruleset lists `CI result`, and the next direct push reports a bypass and succeeds.

## CD readiness design (Phase 8, not implemented)

Grounded in the PRD (deployment rows of sections 6.1 and 6.2, the Phase 8 roadmap, and the migrations row of the test plan): **two containers (web, API), managed PostgreSQL, one domain with path routing, migrations as a release step, secrets from the platform, GitHub Actions CI**. The platform must support long-lived HTTP connections (SSE). The Phase 8 acceptance criteria include "rollback tested once".

### Target flow

```text
push to main ─► CI (CI result green)
             ─► build web + API images ONCE, tagged with the commit SHA, push to registry (record digests)
             ─► staging:    run migrations (one job) ─► deploy digests ─► wait for readyz ─► smoke suite
             ─► manual approval (GitHub Environment "production", required reviewer)
             ─► production: backup/snapshot ─► run migrations (one job) ─► deploy the SAME digests ─► readyz ─► smoke
```

- **Build once, promote the digest.** Never rebuild for production; promote the image digest that passed staging. Configuration comes from runtime environment variables and the platform secret store, per GitHub Environment (`staging`, `production`).
- **Build-time configuration caveat.** `apps/web/next.config.ts` reads `CASELENS_API_ORIGIN` when `next build` starts and compiles it into the `/api/*` rewrite. One image can serve every environment only if (a) the reverse proxy routes `/api/*` to the API before Next.js (the PRD's path routing), or (b) the API has the same internal address in every environment (for example `http://api:4000`). Decide this before writing the Dockerfile.
- **Deploy workflow shape (later).** Trigger on `workflow_run` is not allowed here; use a `push` to `main` job that `needs` the CI jobs, or a `workflow_dispatch` with an image digest input. Grant `contents: read` and `packages: write` (if GHCR) or OIDC `id-token: write` only on the jobs that need them. One `concurrency` group per environment, with `cancel-in-progress: false`. Never run migrations from parallel jobs.

### Migration safety (Drizzle)

- **Exactly one runner.** `pnpm db:migrate` (Drizzle's migrator plus the app-role bootstrap) runs as a single release job before the new version starts, never on app start and never from several instances. Our code (`packages/db/src/admin.ts`) takes no lock, so don't rely on one; the deployment concurrency group serialises it.
- **Roles.** Only the migration job gets `DATABASE_ADMIN_URL` (the owner). The running API gets only `DATABASE_URL`, the restricted role whose `audit_log` rights are SELECT and INSERT.
- **Expand and contract.** Each release must work with both the previous and the new schema: add nullable columns or new tables first; backfill; switch the code; drop old columns only in a later release. Never rename in place.
- **Roll forward only** (runbook). Migrations are never edited after they are applied and have no "down" scripts.
- **Rollback limits.** Rolling back the app (redeploying the previous digest) is safe only while the schema is still backward compatible, which expand-and-contract guarantees. Undoing a destructive migration means restoring a backup or using point-in-time recovery, which loses writes made after it. So: **take a snapshot before every production migration**, and keep point-in-time recovery on.
- **CI before Phase 8.** Add the PRD job: migrate the previous release tag's schema, then the current one (F7).
- **Seeds.** `db:seed` refuses `NODE_ENV=production`. A demo environment gets synthetic data only, through a separate, explicit step.

### Health checks

| Endpoint              | Meaning                                                                             | Use                                                                              |
| --------------------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `GET /api/v1/healthz` | Liveness. `200 {"status":"ok"}`; doesn't touch the database                         | Platform liveness probe; restart on failure                                      |
| `GET /api/v1/readyz`  | Readiness. Runs `select 1`; `503` if the database is unreachable or slower than 2 s | Readiness probe and traffic gate; the deploy waits for it before the smoke suite |

Shutdown: the API drains on SIGTERM within `SHUTDOWN_TIMEOUT_MS` (default 10 s). The platform's stop grace period must be longer.

### Facts needed before any provider-specific workflow

1. Hosting provider(s) for the two containers. Do they support long-lived HTTP (SSE)? What are the request, idle and stream timeouts?
2. Container registry (GHCR or the provider's), and image architecture (amd64 or arm64).
3. Domain, DNS and TLS. Which component does the path routing (`/` → web, `/api` → API): a provider proxy, an ingress, or a separate reverse proxy? This resolves the build-time caveat.
4. Managed PostgreSQL provider. Version 18? Backup schedule, point-in-time-recovery window, and snapshot-before-migrate support.
5. How the platform runs a one-off migration job (release command, job or task) and guarantees a single instance.
6. Secret store, and who owns `BETTER_AUTH_SECRET`, `DATABASE_URL` and `DATABASE_ADMIN_URL` per environment. GitHub Environment secrets or OIDC to the provider?
7. Staging separate from production, with its own database and secrets? Is staging always on or on demand?
8. Who approves production deploys? Are GitHub Environments with required reviewers available for this repository's visibility and plan?
9. Platform scheduler for the stale-run reaper and the retention purge (PRD).
10. Where logs and traces go, and their retention (OpenTelemetry arrives in a later phase).
11. Budget and scale limits: instance counts, autoscaling (affects migration and reaper assumptions).
12. Rollback procedure to test once: redeploy the previous digest, and restore from backup in staging.
