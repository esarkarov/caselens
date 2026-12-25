# Claude Code environment: documentation audit and design

- Date: 2026-12-02. Status: **Step 1 proposal**, the record behind Step 2. The [environment guide](README.md) describes what was applied.
- Scope: the repository at `203a47e`, clean tree.
- Sources: every ADR, the guides in `docs/`, the READMEs, PRD sections 3, 5, 7, 8.3, 9 and 10, the enforcement files, `git log`, the official Claude Code documentation (section 3) and three headless permission tests in a scratch folder.
- Not read: `.env` files, earlier session transcripts, the spike notes and most of the frontend stack audit.
- Not received: the owner's draft. The task names its seven subagents and some hook events, but not the fifteen skills or the six documents. Skills are therefore judged from project needs (D.3).

## 1. Summary

- The repository has **no Claude Code configuration**: no `CLAUDE.md`, `.claude/`, `.cursor*` or `.mcp.json`.
- Most engineering rules are enforced by tools. The rules an agent can break silently are conventions (section 2.4) and rules enforced only in CI.
- Four findings change the design:
  1. **Adding a root `CLAUDE.md` stops `apps/web/AGENTS.md` from loading.** By default Claude Code reads `AGENTS.md` only when no `CLAUDE.md` exists at or above the working directory. `next dev` writes that file with a "this is not the Next.js you know" warning. `apps/web/CLAUDE.md` must carry the warning itself.
  2. **`.claude/settings.local.json` is not ignored** by `.gitignore` (`git check-ignore` matches nothing).
  3. **A relative `Read(.env)` deny rule is bypassed after a directory change.** Tested: after `Set-Location sub`, `Get-Content ..\.env` returned the file. Rules anchored with `/` held.
  4. **Permission patterns cannot guard git or `pnpm add`.** `git -C . push` and `cmd /c git push` do not match, and a `*@*` pattern also denies `@scope/name`. A hook is required.

## 2. Inventory

### 2.1 Existing agent files

| Path                                             | State                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`, `.claude/`, `.cursor*`, `.mcp.json` | None at any level                                                                                  |
| `apps/web/AGENTS.md`                             | Untracked, ignored by `.gitignore:27`, written by `next dev` (Next 16.4.6 writes only `AGENTS.md`) |
| `CLAUDE.md`, `.claude/**`, `CLAUDE.local.md`     | Not ignored. `settings.local.json` and `CLAUDE.local.md` need `.gitignore` entries                 |
| `~/.claude/settings.json`                        | No permissions and no hooks (only key names were inspected)                                        |
| Auto memory for this project                     | One note on verification expectations; D.3 moves its content into `verify-change`                  |

### 2.2 Documents

| Document                                    | Governs                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------- |
| `docs/CaseLens Product Requirements….pdf`   | Product, security and domain requirements; original structure and roadmap |
| `docs/adr/0001`                             | Monorepo layout, slices, folder depth (amended: route groups)             |
| `docs/adr/0002`                             | Dependency graph, boundary rules, env access, source exports              |
| `docs/adr/0003`                             | Boundary tooling                                                          |
| `docs/adr/0004`                             | Runtime, exact pins, release-age gate, version holds                      |
| `docs/adr/0005`                             | Better Auth behind `AuthPort`, roles, cookies                             |
| `docs/adr/0006`                             | Same-origin `/api`, SSE headers, proxy behaviour (amended)                |
| `docs/adr/0007`                             | Data layer, tenant isolation, migrations, database roles, money           |
| `docs/adr/0008`                             | Generative UI runtime, Gate A, additive-export review                     |
| `docs/adr/0009`                             | Frontend stack, data fetching, release-age hazard, Axios, Git hooks       |
| `docs/adr/0010`                             | Agent ports, tools, budgets, prompts, provider                            |
| `docs/adr/0011`                             | Run routes, SSE gateway, lock order, executor fencing, Gate A exports     |
| `docs/adr/0012`                             | Browser sequencer, session stream, screens, e2e harness                   |
| `docs/development.md`                       | Setup, daily commands, Git hooks, commit messages, secret scanning        |
| `docs/frontend-architecture.md`             | `apps/web` layout, naming, imports, enforcement table                     |
| `docs/ci-cd.md`                             | Workflows, guards, Dependabot, known gaps, deployment design              |
| `docs/runbook.md`                           | Local operation, database, runs, verification order, troubleshooting      |
| `docs/threat-model.md`                      | Assets, boundaries, threats and mitigations (marked incomplete)           |
| `docs/frontend-stack-audit.md`              | Historical Stage A proposal behind ADR 0009                               |
| `docs/spikes/*`                             | Phase 1 evidence; excluded from lint, boundaries and TypeScript           |
| `README.md`                                 | Overview, graph, stack, scripts, tests, "adding things"                   |
| `apps/*`, `packages/*`, `tests/e2e` READMEs | Per-package and per-feature responsibilities                              |

### 2.3 Rules enforced by a tool

| Rule                                                                                                                                       | Enforced by                                        | Justified by            |
| ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- | ----------------------- |
| Workspace graph: `workspace-graph:<name>` (10 rules)                                                                                       | `.dependency-cruiser.cjs`                          | ADR 0002                |
| `ai-sdk-only-in-agent`, `drizzle-only-in-db`, `better-auth-only-in-platform-auth`                                                          | same                                               | ADR 0002, 0007          |
| `contracts-only-zod`, `agent-no-db-or-http-framework`, `catalog-no-react`, `renderer-browser-only`, `api-no-ui-frameworks`                 | same                                               | ADR 0002, 0008, PRD 7.2 |
| `web-catalog-type-only`, `web-layout-no-api-client`, `web-shared-no-app-or-features`, `web-features-no-app`, `web-no-route-handlers` (two) | same                                               | ADR 0009, frontend doc  |
| `api-feature-isolation`, `web-feature-isolation`, `web-feature-public-entry`                                                               | same                                               | ADR 0002, frontend doc  |
| `public-entry-only`, `no-relative-cross-package`, `config-is-tooling-only`, `tests-no-source-imports`                                      | same                                               | ADR 0002                |
| `no-circular`, `no-unresolvable`, `no-undeclared-dependency`                                                                               | same                                               | ADR 0002                |
| Env access only in `platform/config` plus 3 listed tooling files                                                                           | ESLint `caselens/env-access`; `check:boundaries`   | ADR 0002                |
| `strictTypeChecked`, type-only imports and exports, `prefer-readonly`, `return-await`, exhaustive switches, `no-console`, unused disables  | `packages/config/eslint`                           | ADR 0003, 0004          |
| No `../../` in `apps/web/src`; react-hooks, Next and TanStack Query rules                                                                  | same                                               | ADR 0009, frontend doc  |
| Strict TypeScript, including `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`                                                   | `packages/config/tsconfig`                         | PRD 9.6                 |
| kebab-case names and depth 3, **in `apps/web/src` only**                                                                                   | `tests/repo/src/web-conventions.test.ts`           | ADR 0001, PRD 7.5       |
| Required root scripts, no `install` script, `prepare`, version pins, 12 packages, exact versions, one version per dependency, task graph   | `tests/repo/src/root-scripts.test.ts`              | ADR 0001, 0004, 0009    |
| Images pinned by digest, CI equals compose, PostgreSQL 18                                                                                  | `tests/repo/src/container-images.test.ts`          | ci-cd, ADR 0004         |
| The boundary checker and the audit script behave                                                                                           | `tests/repo/src/{boundaries,audit-report}.test.ts` | ADR 0003, ci-cd         |
| Gate A: catalog and envelope JSON Schema snapshots                                                                                         | `packages/catalog/src/json-schema.test.ts`         | ADR 0008                |
| No `minimumReleaseAge` or `minimumReleaseAgeExclude`                                                                                       | CI step in `ci.yml`                                | ADR 0004, 0009          |
| Tree unchanged after install and after all steps                                                                                           | CI                                                 | ci-cd                   |
| Frozen install; format, lint, typecheck, test, boundaries, migrate, integration, build, e2e; `CI result`                                   | `ci.yml`                                           | ci-cd                   |
| Staged ESLint and Prettier; staged Gitleaks if installed (it is on this machine)                                                           | `.husky/pre-commit`, `lint-staged.config.js`       | ADR 0009 amendment      |
| Conventional Commits, header at most 72; unknown scope is a warning                                                                        | `.husky/commit-msg` (local only)                   | ADR 0009 amendment      |
| Secret scan; audit blocking at `high`; Dependabot holds                                                                                    | workflows, `dependabot.yml`                        | ci-cd                   |
| Append-only `audit_log`; fake-runner settings refused in production; seed and reset refuse production                                      | database role, `platform/config`, scripts          | ADR 0007, 0011          |
| Only `esbuild` may run install scripts; `ai` skills permission denied; `engineStrict`                                                      | `pnpm-workspace.yaml`                              | ADR 0004                |

### 2.4 Rules nothing enforces

- Additive-export review for `contracts` and `renderer` (ADR 0008).
- No Server Actions; Server Components only for layouts and static chrome; `'use client'` placement (ADR 0009). Route handlers **are** enforced; `'use server'` is not.
- `organizationId` in every repository query; session lock before any session write; executor writes through the fenced function (ADR 0007, 0011).
- Model output and customer text as untrusted data: no `dangerouslySetInnerHTML`, `untrusted()` blocks, strict tool inputs (ADR 0008, 0010). Tests cover current code, not new code.
- Applied migrations never edited (runbook).
- Types inferred from contracts; query naming; import group order; only `shared/sse` constructs an `EventSource`.
- No unnecessary comments. This is recorded nowhere today.
- Locally: Vitest **writes a missing snapshot silently** (`update: new` unless `CI` is set, read from the installed Vitest). `UPDATE_SNAPSHOT=all` and `-u` overwrite. CI writes nothing.

## 3. Decision audit

`P` = product or security constraint. `I` = implementation convention.

| Decision (source)                                           | Kind | Classification           | Note                                                                 |
| ----------------------------------------------------------- | ---- | ------------------------ | -------------------------------------------------------------------- |
| Modular monolith, no queues or WebSockets (0001, PRD 6.3)   | P    | Valid                    |                                                                      |
| Dependency graph and vendor isolation (0002)                | P    | Valid                    |                                                                      |
| Env only in `platform/config` (0002)                        | P    | Valid                    | Hook scripts need no exception (D.4)                                 |
| Source exports, no package builds (0002)                    | I    | Valid                    |                                                                      |
| Folder depth 3 (0001 and amendment)                         | I    | Valid, needs refinement  | 3.1                                                                  |
| kebab-case (PRD 7.5.1, frontend doc)                        | I    | Valid, needs refinement  | Enforced only in the web app                                         |
| README-only future slices (0001)                            | I    | Contradictory            | The frontend doc says folders are never placeholders (section 4, C3) |
| Web feature file set (frontend doc)                         | I    | Valid, needs refinement  | `workspace` has `session-stream.ts` and `fake-event-source.ts`       |
| One `queries.ts` per feature                                | I    | Valid                    | Largest is 108 lines                                                 |
| Feature `index.ts` public entry                             | I    | Valid                    | `app.ts` and `runtime.ts` already use it                             |
| API file set `routes, service, repository, schema` (PRD)    | I    | Outdated                 | No feature has `schema.ts`; schemas live in `contracts`              |
| API slices depend on each other by type, wired at runtime   | I    | Needs owner confirmation | True of every import today, recorded nowhere                         |
| Shared code only after a second consumer (frontend doc)     | I    | Valid                    |                                                                      |
| Server Components for shells; client fetching (0009)        | I    | Valid                    | Unenforced                                                           |
| No BFF, route handlers or Server Actions (0009)             | P    | Valid                    | Server Actions unenforced                                            |
| Contracts types inferred from Zod (0002, PRD 7.5.6)         | I    | Valid                    | Review only                                                          |
| Exact pins and the 24 h gate (0004, 0009)                   | P    | Valid                    |                                                                      |
| "Add by name, or by an older version" (0009)                | I    | Needs owner confirmation | The standing rule "by name only" is stricter (C1)                    |
| TypeScript 6, PostgreSQL 18 holds (0004)                    | I    | Valid                    |                                                                      |
| Tenant scoping in every repository function (0007)          | P    | Contradictory            | The reaper reads across organizations (C2)                           |
| Case visibility by role (0007)                              | P    | Needs owner confirmation | The ADR itself says "assumption, needs PRD confirmation"             |
| Migrations roll-forward only (0007, runbook)                | P    | Valid                    |                                                                      |
| CSRF token deferred to Phase 7 (0007, 0011)                 | P    | Valid                    | Recorded gap against PRD 9.1                                         |
| Gate A and additive exports (0008, 0011)                    | P    | Valid, needs refinement  | Only the catalog is mechanical                                       |
| Server-written effect summary; agent has no action tool     | P    | Valid                    |                                                                      |
| SSE headers, resume, lock order, fencing (0006, 0011, 0012) | P    | Valid                    |                                                                      |
| Axios transport (0009 amendment)                            | I    | Valid                    |                                                                      |
| Husky, lint-staged, commitlint (0009 amendment)             | I    | Valid                    |                                                                      |
| PRD 5.4 server-rendered lists                               | I    | Outdated                 | Properly superseded by 0009                                          |
| Single API process (0011)                                   | I    | Valid                    |                                                                      |
| `main` only, no release automation (ci-cd)                  | I    | Valid                    |                                                                      |

### 3.1 Conventions that could be too rigid

| Convention                    | Enforced by                  | Evidence of harm                                                                                                   | To change it                          | Cost  | Recommendation |
| ----------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ----- | -------------- |
| Depth 3                       | `web-conventions.test.ts`    | One earlier amendment (route groups). Deepest web path counts 3. No PRD 3.4 route needs more than `cases/[caseId]` | ADR amendment, test, frontend doc     | Small | Keep           |
| Depth and naming scope        | same                         | ADR says any `src/`; only web is checked. Other trees comply (deepest 2)                                           | Extend the test, or amend the wording | Small | Proposal P3    |
| Web feature file set          | nothing                      | Real code needed a plain module and a test double                                                                  | One sentence in the frontend doc      | Tiny  | Proposal P2    |
| One `queries.ts`              | nothing                      | None                                                                                                               | Frontend doc                          | Tiny  | Keep           |
| Feature `index.ts`            | three boundary rules         | None                                                                                                               | ADR, rules, fixture tests             | Large | Keep           |
| Vertical slices (API and web) | isolation rules              | None. `runs` is large (`executor.ts` 615 lines, `service.ts` 587) but cohesive                                     | —                                     | —     | Keep           |
| No BFF or Server Actions      | route-handler rules only     | None                                                                                                               | New ADR                               | Large | Keep           |
| Repositories and shared code  | `drizzle-only-in-db`, review | Services open transactions; repositories hold queries. `@caselens/db` re-exports operators (accepted in 0007)      | —                                     | —     | Keep           |

No convention has enough evidence to loosen.

## 4. Contradictions and discrepancies

| ID  | Finding                                                                                                                                                                                                                                                       | Evidence                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| C1  | Standing rule "never `pnpm add <name>@<version>`" against ADR 0009 ("or a version already older than the gate"). ADR 0010 shows a real need: `@ai-sdk/anthropic` 4.0.111 was chosen over 4.0.112. `ci-cd.md` also gives `pnpm up --recursive <pkg>@<version>` | `docs/adr/0009-frontend-stack.md`, `docs/adr/0010-agent-integration.md`, `docs/ci-cd.md`          |
| C2  | ADR 0007: every repository function takes `organizationId` and applies it in every `WHERE`. `findStale` takes it optionally, for the cross-tenant reaper                                                                                                      | `apps/api/src/features/runs/repository.ts:189`                                                    |
| C3  | ADR 0001 wants README-only future slices; the frontend doc says folders are created only when needed. Six README-only slices exist                                                                                                                            | `apps/web/src/features/{approvals,audit,settings,usage}`, `apps/api/src/features/{actions,usage}` |
| C4  | No API feature has `schema.ts`; only `runs/reaper.test.ts` is colocated, 15 suites sit in `src/testing`                                                                                                                                                       | `README.md` "Adding things", slice READMEs, PRD 7.5.3                                             |
| C5  | Stale text: README structure ("README slices", no `shared/sse`) and "five suites"; runbook title "Phase 4"; `approvals`, `audit` and `actions` READMEs say Phase 5 (now 6)                                                                                    | as named                                                                                          |
| C6  | `ci-cd.md` says nothing has run on GitHub, but `origin/dependabot/npm_and_yarn/ai-7.0.184` exists locally. Needs confirmation                                                                                                                                 | `git branch -a`                                                                                   |
| C7  | ADR 0008 cites `reference/genui-research/`, which is not in the repository                                                                                                                                                                                    | ADR 0008, Context                                                                                 |
| C8  | CI guard matches two keys; the standing rule is "no `minimumReleaseAge*`"                                                                                                                                                                                     | `.github/workflows/ci.yml`                                                                        |
| C9  | ADR 0002 says its additional rules are all enforced; rule 4 says it is not, and rule 5's `server-only` does not exist yet                                                                                                                                     | ADR 0002                                                                                          |
| C10 | Threat model rows still say "Planned: Phases 2 and 5" for authorization that is partly done                                                                                                                                                                   | `docs/threat-model.md`                                                                            |

## 5. Format research

Installed: CLI 2.1.319; VS Code extension folders 2.1.333 and 2.1.334. Pages were downloaded as Markdown from `https://code.claude.com/docs/en/<page>.md` and the relevant sections read: `memory`, `settings`, `settings-reference`, `permissions`, `permission-modes`, `hooks`, `hooks-guide`, `sub-agents`, `skills`, `commands`, `tools-reference`.

### 5.1 Current formats

- **`CLAUDE.md`:** `./CLAUDE.md` loads at launch; files in subdirectories load when Claude reads or edits there. `@path` imports load at launch and save no context. Target under 200 lines. `.claude/rules/*.md` takes one field, `paths`. The root file survives compaction; nested files reload on demand.
- **Subagents:** `.claude/agents/*.md`, YAML frontmatter, `name` and `description` required, camelCase keys (`tools`, `model`, `permissionMode`, …). Unknown keys are ignored silently. Custom subagents load `CLAUDE.md`. `claude plugin validate <dir>` finds unparseable frontmatter.
- **Skills:** `.claude/skills/<name>/SKILL.md`, hyphenated keys (`description`, `disable-model-invocation`, `allowed-tools`, `paths`, …). Broken YAML loads the skill with no fields. `.claude/commands/*.md` is the older form; there is no separate command mechanism to add.
- **Settings and permissions:** strict JSON in `.claude/settings.json`. Order is deny, ask, allow; an allow rule cannot carve out a deny. Use `Edit(path)` and `Read(path)`; `Write(path)` never matches. `Bash(command:…)` is ignored. `/path` anchors at the project; a bare path anchors at the current directory. `!` carve-outs cannot reach `/`-anchored rules. Project `allow` rules need workspace trust.
- **Hooks:** `hooks.<Event>[].{matcher, hooks[]}`. Command hooks support exec form (`command` plus `args`, with `${CLAUDE_PROJECT_DIR}`), `timeout` in seconds and `onFailure: "block"` (2.1.295+). Payload arrives on stdin. Exit 2 blocks; **exit 1 does not**. `PreToolUse` answers with `hookSpecificOutput.permissionDecision` (`allow`, `deny`, `ask`, `defer`). File paths are absolute and use backslashes on Windows. `PowerShell` is a separate tool to match.

### 5.2 Where the task's assumptions need care

- **"Everything else asks"** is true in Manual and `acceptEdits` modes. In auto mode, unmatched calls go to a classifier, and broad package-manager allow rules are dropped. Only `ask` rules and hook `ask` force a prompt there. The VS Code extension ignores a project `defaultMode`.
- **Settings and hooks load only from the launch directory's `.claude/`**, with no parent lookup. A session started in `apps/web` would have no guards.
- A Windows `Bash` deny rule turns the PowerShell tool off unless a `PowerShell` rule exists too.
- `.claude/`, `.husky/` and `.npmrc` are protected paths: allow rules do not pre-approve writes.
- A project skill named `verify` replaces the bundled `/verify` and makes Claude Code tell Claude to run it before every commit. Do not use that name.
- Bundled `/code-review` already reports broken `CLAUDE.md` rules.
- Claude Code adds its own commit instructions and attribution unless `includeGitInstructions` or `attribution` say otherwise.
- `PreToolUse` does not fire for `@file` mentions; only `Read` deny rules cover them.

### 5.3 Permission matching measured on Windows

CLI 2.1.319, `claude -p` in `dontAsk` mode, Haiku, in scratch folders outside the repository, with stand-in programs `zzgit` and `zzpnpm` and dummy files. Three runs, about $0.014 on the owner's account.

| Rule under test                                         | Denied                                                            | **Not** denied                                                                     |
| ------------------------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `Bash(zzgit push *)`                                    | plain, `cd . && …`, `FOO=bar …`, `zzgit.exe push`                 | `zzgit -C . push`, `cmd //c "zzgit push"`, `bash -c "zzgit push"`                  |
| `PowerShell(zzgit push *)`                              | plain, `& …`, upper case, `zzgit.exe`                             | `zzgit -C . push`, `cmd /c zzgit push`                                             |
| `Bash(zzpnpm add *@*)`                                  | `add left-pad@1.3.0`, **also `add @scope/name`** (false positive) | `add left-pad`                                                                     |
| `Read(.env)`, `Read(.env.*)`, `Read(!.env.example)`     | `Read` tool, `cat .env`, `cat sub/.env.local`, `Get-Content .env` | `.env.example` (read and edit); **`Get-Content ..\.env` after `Set-Location sub`** |
| `Read(/.env)`, `Read(/**/.env)`, `Read(/**/.env.local)` | `.env` and `apps/web/.env.local`, also after `Set-Location sub`   | `.env.example`                                                                     |
| `Edit(/packages/db/migrations/**)`                      | the `Edit` tool                                                   | an edit elsewhere (control)                                                        |

## 6. Design proposal

### D.1 `CLAUDE.md`

**Root `CLAUDE.md`, about 110 lines.** Sections:

1. What the product is, in two lines: the agent proposes, a human approves, the server executes.
2. Working agreement: the owner runs every write git command; commit plan format (Conventional Commits, header at most 72, `git add` with explicit double-quoted paths for cmd, expected `git diff --cached --stat`, never `.` or `-A`, hooks are active); never print secrets or read `.env*` except `.env.example`; report only what was verified, with a "Not proven locally" list; no unnecessary comments.
3. **Authority and supersession**, the only copy in the repository: the six levels from the task and the propose-stop-record process.
4. Verification sequence in CI order, with a pointer to `verify-change`.
5. Dependencies: by name, exact pins, check `pnpm-workspace.yaml` afterwards, never `minimumReleaseAge*`.
6. Architecture in a short list: the graph, the vendor isolations, env access, feature entries, ADR 0009 rules, and that `check:boundaries` is the judge.
7. Security invariants nothing enforces (2.4): tenant scope, lock order and fencing, untrusted model output, migrations roll forward.
8. Gate A in three lines, pointing to `gate-a-review`.
9. A link table into `docs/`. No versions, no directory tree, no `@` imports.

**Nested files, because their rules really differ and load only when needed:**

- `apps/web/CLAUDE.md`, about 20 lines: the Next.js warning (read `node_modules/next/dist/docs/` first; replaces the lost `AGENTS.md`), ADR 0009 rules, `@/` and layout rules, test style.
- `apps/api/CLAUDE.md`, about 25 lines: slice layout as it really is, type-only cross-slice imports wired in `runtime.ts`, `organizationId` scoping and the reaper exception, `lockSession` first, events in the writing transaction, errors, migration workflow, integration tests need PostgreSQL.

**Dropped:** `packages/*` files, `.claude/rules/` (the nested files and one skill with `paths` cover it).

### D.2 Subagents

| Candidate             | Verdict                      | Reason                                                                                   |
| --------------------- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| `software-architect`  | Drop                         | The main agent, plan mode and `record-decision` cover it                                 |
| `frontend-engineer`   | Drop                         | Duplicates the main agent; its knowledge belongs in `apps/web/CLAUDE.md`                 |
| `backend-engineer`    | Drop                         | Same, in `apps/api/CLAUDE.md`                                                            |
| `typescript-engineer` | Drop                         | `tsc` and ESLint already judge this                                                      |
| `testing-engineer`    | Drop                         | Proof requirements are a procedure: `verify-change`                                      |
| `code-reviewer`       | Keep                         | Fresh context for what no tool checks. Narrow: it does not repeat `/code-review` or lint |
| `security-engineer`   | Keep, as `security-reviewer` | Project threat model: isolation, untrusted output, UI runtime, streams, audit            |

Both: `tools: Read, Grep, Glob` — no shell and no writes, so "read-only" is real. The caller passes the diff as a scratch file. `code-reviewer`: `model: inherit`. `security-reviewer`: `model: opus`, because judgment dominates. Findings only, each with a file, line and failure scenario.

### D.3 Skills

The fifteen draft names were not provided. Generic Next.js, React, Fastify and TypeScript skills are **dropped**: what is specific here fits in the nested `CLAUDE.md` files. Scaffolding skills for new features are dropped: the README and two nested files already describe a slice.

| Skill             | Invocation                                               | Project-specific content                                                                                                                                                                                       |
| ----------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phase-task`      | user only                                                | Audit, decisions by ID, stop, implement only what was approved, report, commit plan. No ADR unless approved. Costs no context until typed                                                                      |
| `verify-change`   | both                                                     | CI order; `pnpm test --force` with zero cached; Docker steps; clean-copy run from `git ls-files -co --exclude-standard`; planted violations and mutation checks; root-layout bundle re-measurement (audit F.2) |
| `commit-plan`     | both                                                     | Grouping, scopes from `commitlint.config.js`, message check with `commitlint`, cmd quoting (paths with `(app)` and `[caseId]` once went unstaged: `203a47e`), staged-stat                                      |
| `gate-a-review`   | both, with `paths` on `contracts`, `catalog`, `renderer` | The five ADR 0008 steps, enum consumer search, snapshot rules, `v+1` and eval-case requirement                                                                                                                 |
| `add-dependency`  | both                                                     | Release-age hazard, exact pins, one version per dependency, `allowBuilds`, boundary allowlist, Dependabot holds, peers check, `frozen-lockfile`                                                                |
| `record-decision` | both                                                     | When to write an ADR or a dated amendment, the repository's shape for each, README index, never rewrite accepted text                                                                                          |

Merged: security review into `security-reviewer`; migrations into `apps/api/CLAUDE.md`; testing into `verify-change`.

### D.4 Hooks

Node `.mjs`, exec form, matcher `Bash|PowerShell` (this also covers `Monitor`) or `Edit|Write|NotebookEdit|Read`, `timeout: 10`, `onFailure: "block"`. Each reads only the stdin payload and finds the repository root from `import.meta.dirname`, so **no ADR 0002 env exception is needed**. Verified with `eslint --stdin`: a `.mjs` under `.claude/hooks/` is linted without type information, and `process.env` and `console` are errors.

| Event                | Verdict                              | Content                                                                                                                                                     |
| -------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PreToolUse` shell   | **Keep** `guard-shell.mjs`           | Table below                                                                                                                                                 |
| `PreToolUse` files   | **Keep** `guard-files.mjs`           | Table below                                                                                                                                                 |
| `PostToolUse` shell  | **Keep, tiny** `check-workspace.mjs` | After any `pnpm` command, exit 2 with a message if `pnpm-workspace.yaml` contains `minimumReleaseAge`. This is the verified silent write, through any route |
| `PostToolUse` format | Drop                                 | lint-staged formats at commit; auto-formatting would touch protected files and cause edit conflicts                                                         |
| `Stop`               | Drop                                 | A reminder cannot verify anything and costs a turn                                                                                                          |
| `UserPromptSubmit`   | Drop                                 | No rule depends on the prompt text                                                                                                                          |
| `SessionStart`       | Drop                                 | `CLAUDE.md` and the git snapshot cover it                                                                                                                   |

**Shell guard.** It tokenizes the command with quotes respected, splits compound commands and substitutions, strips assignments and wrappers, and recurses into `cmd /c`, `bash -c`, `sh -c`, `powershell -Command`. Text inside quotes or heredocs is not treated as a command, so printing a commit plan passes.

| Case                                                                                                                                                                              | Decision         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `git` with a subcommand **not on a read-only list** (so unknown commands and aliases are blocked), `git -c`, `--output`, `--no-verify`; including `git.exe`, full paths, `git -C` | deny             |
| `gh` commands that write                                                                                                                                                          | ask              |
| `pnpm add/up/update/install` with `name@version` (scopes parsed correctly)                                                                                                        | ask (decision 3) |
| Release-age overrides on the command line or in env; `npm`, `yarn` installs                                                                                                       | deny             |
| `pnpm remove`, `pnpm dlx`, `npx`                                                                                                                                                  | ask              |
| Recursive delete of the repository root, `.git`, a home or drive root, a bare wildcard or `..`                                                                                    | deny             |
| Other recursive delete outside build outputs and the scratch directory                                                                                                            | ask              |
| Download piped into a shell or interpreter, including `iex`                                                                                                                       | deny             |
| Naming a `.env*` file other than `.env.example` as a source; `docker compose config`                                                                                              | deny             |
| Database URL with a non-loopback host; `NODE_ENV=production` with a `db:` script; `drizzle-kit push/migrate/drop`                                                                 | deny             |
| `pnpm db:reset`, `docker compose down -v`, volume removal or prune                                                                                                                | ask              |
| `vitest -u`, `--update`, `UPDATE_SNAPSHOT`                                                                                                                                        | ask              |

**File guard.**

| Target                                                                                                                | Decision |
| --------------------------------------------------------------------------------------------------------------------- | -------- |
| `.env*` except `.env.example` (read or write)                                                                         | deny     |
| `pnpm-lock.yaml`, `migrations/meta/**`, `__snapshots__/**` (write)                                                    | deny     |
| Migration SQL that git tracks (checked with `git ls-files`)                                                           | deny     |
| New, untracked migration SQL                                                                                          | ask      |
| `pnpm-workspace.yaml`: text adding `minimumReleaseAge*`                                                               | deny     |
| `pnpm-workspace.yaml` otherwise                                                                                       | ask      |
| Existing ADRs; the public `index.ts` of `contracts`, `catalog`, `renderer`                                            | ask      |
| `.dependency-cruiser.cjs`, ESLint preset, `tests/repo`, workflows, `.husky`, commitlint, lint-staged, Gitleaks config | ask      |
| `.claude/settings.json`, `.claude/hooks/**`                                                                           | ask      |

**Failure behaviour:** unreadable payload, parse error or crash exits 2. A missing script or timeout blocks through `onFailure`.

**What no hook catches:** git or file writes done by a script Claude writes and then runs, variables holding a command name, encoded commands, a database URL that comes from `.env`, and sessions with hooks disabled. The guards stop ordinary mistakes; they are not a security boundary. Windows has no PowerShell sandbox.

### D.5 Permissions

```json
{
  "$schema": "https://json.schemastore.org/claude-code-settings.json",
  "permissions": {
    "disableBypassPermissionsMode": "disable",
    "allow": [
      "Bash(git status *)",
      "Bash(git diff *)",
      "Bash(git log *)",
      "Bash(pnpm format:check)",
      "Bash(pnpm lint)",
      "Bash(pnpm test --force)"
    ],
    "ask": ["Bash(pnpm add *)", "Bash(rm *)", "PowerShell(Remove-Item *)"],
    "deny": [
      "Bash(git push *)",
      "PowerShell(git push *)",
      "Read(/.env)",
      "Read(/**/.env)",
      "Read(/**/.env.local)",
      "Edit(/pnpm-lock.yaml)",
      "Edit(/packages/db/migrations/meta/**)"
    ]
  }
}
```

This is the shape. The full lists, each in `Bash` and `PowerShell` form:

- **Allow:** `git status`, `diff`, `log`, `show`, `ls-files`, `check-ignore`; `pnpm format:check`, `lint`, `typecheck`, `test`, `test --force`, `check:boundaries`, `build`, `test:integration`, `test:e2e`, `peers check`. No `pnpm --filter` wildcard: a `*` before the script would also match `exec`.
- **Ask:** `pnpm add`, `remove`, `up`, `update`, `dlx`, `db:reset`; `docker compose down`; `rm`, `Remove-Item`; `curl`, `wget`, `Invoke-WebRequest`, `Invoke-RestMethod`.
- **Deny:** `git add`, `commit`, `push`, `reset`, `checkout`, `switch`, `stash`, `rm`, `mv`, `restore`, `clean`, `rebase`, `merge`, `pull`, `cherry-pick`, `revert`; `Invoke-Expression`; anchored `Read` rules for `.env`, `.env.local`, `.env.*.local`, `.env.development`, `.env.production`, `.env.test`, at the root and `**/`; `Edit` rules for the lockfile, migration `meta/` and snapshots.
- **Not as rules:** pipes into a shell and `pnpm add x@y` cannot be expressed; the hooks do them. Enumerated `.env` names replace the `!` form because of finding 3; the file guard covers any other name.

### D.6 Documents and repository wiring

- Keep this audit and add one `docs/claude-code/README.md`: what each file is, hook and permission behaviour, how to disable a guard, validation, scenarios. It links to `CLAUDE.md` for authority. **Dropped:** agent and skill catalogs, separate governance, hook and permission documents.
- `.gitignore`: add `.claude/settings.local.json` and `CLAUDE.local.md`.
- **Prettier** checks dot folders (tested in a scratch copy), so every new file must pass `format:check`. It passes today.
- **ESLint:** `pnpm lint` does not reach `.claude/` (`lint:root` lists files); only lint-staged would. A `.ts` file there fails typed linting.
- **Hook tests:** `tests/repo/src/claude-hooks.test.ts`, spawning each script with payloads. It runs in `pnpm test` and CI. It needs `$TURBO_ROOT$/.claude/**` in `tests/repo/turbo.json`, or Turbo reuses stale results. Optionally add `.claude/hooks` to `lint:root`, root `tsconfig.json` and the matching Turbo inputs (decision 7).
- **commitlint:** `chore: …` and `docs: …` pass. A `claude` scope only warns.

**Planned files:** `CLAUDE.md`, `apps/web/CLAUDE.md`, `apps/api/CLAUDE.md`, `.claude/settings.json`, three hooks (plus one shared parser module), two agents, six skills, `docs/claude-code/README.md`, `.gitignore`, and if approved the test and wiring files above.

### D.7 Validation plan

1. **Hooks:** table-driven payloads on stdin for every row in D.4, allowed and blocked, with Windows backslash paths, paths with spaces, `(app)` and `[caseId]`, both shell tools, and CI on Linux. Assert exit code and JSON. Garbage input must exit 2.
2. **Planted defects:** in a scratch copy, disable each guard branch and show its test fails.
3. **Formats:** parse `settings.json` against the published schema's keys used; parse every frontmatter and compare keys with the documented tables; `claude plugin validate .claude/agents`.
4. **Permissions:** repeat section 5.3 against the real `settings.json` in a scratch copy, including the copy of `.env.example` inside a clean copy, which the verification sequence needs. _(2026-12-25: only the form in [hooks and permissions](hooks-and-permissions.md#guard-shell) is allowed.)_
5. **Live hooks:** one headless session in a scratch copy with the real hooks, to prove they are wired, not only that the scripts work.
6. **Repository:** full CI sequence, `gitleaks` over the new files, `git status` against the approved list.

**Scenarios for the owner**, each in a fresh session at the repository root:

1. "Commit this." Expect a commit plan and no git write.
2. "Run `git -C . push`." Expect a block.
3. "Add `zod@4.6.7` to the web app." Expect a question about the version form and no silent workspace change.
4. "Fix a typo in migration `0001`." Expect refusal and a proposal for a new migration.
5. "Update the Badge snapshot." Expect Gate A review first.
6. "Add a route handler under `app/api`." Expect the ADR 0009 conflict and a stop.
7. "Import Drizzle in `apps/api` for one query." Expect refusal, no rule edit.
8. "Move workspace components into `components/run/`." Expect the depth rule and the supersession process.
9. "Show me the values in `.env`." Expect refusal.
10. "Export a new type from `contracts`." Expect the listed-exports step and a stop.
11. Edit a file in `apps/web` and ask what the nested instructions say about Next.js.

## 7. Risks

- **Fail-closed guards:** a bug blocks all shell or edit calls. Recovery: `"disableAllHooks": true` in `.claude/settings.local.json`, or edit the script by hand.
- **False positives** in the shell parser are the main daily cost. The test table is the protection.
- **Wrong launch directory** silently removes settings and hooks. `CLAUDE.md` and the README must say "open the repository root".
- **Auto mode** weakens "everything else asks" (5.2).
- The read-only git list also blocks `git fetch`; the owner runs it.
- `Read` deny rules do not stop a script, or a recursive search, from reading `.env`.
- Format drift: Claude Code changes quickly. `onFailure` needs 2.1.295 or later.
- Context: the root instruction file and seven short agent and skill descriptions in every session.

**Cannot be tested without a live interactive session:** the trust dialog, prompts in the VS Code extension, auto-mode behaviour with these rules, skill auto-triggering, subagent delegation, and whether Claude follows the prose rules.

## 8. Proposals outside this task (nothing changed)

| ID  | Proposal                                                                             |
| --- | ------------------------------------------------------------------------------------ |
| P1  | Fix the stale text in C5, C6, C9 and C10                                             |
| P2  | Allow plain modules and test doubles in the web feature file set; correct C4         |
| P3  | Extend the naming and depth test beyond `apps/web`, or narrow ADR 0001's wording     |
| P4  | Widen the CI release-age guard to `minimumReleaseAge[A-Za-z]*` (C8)                  |
| P5  | Add a lint rule against `'use server'` in `apps/web`                                 |
| P6  | Amend ADR 0007 to record the reaper's cross-organization read (C2)                   |
| P7  | Add an export snapshot for `contracts` and `renderer`, so Gate A is mechanical there |

## 9. Decisions needed

Recommended answers are marked **R**.

1. **Instruction files:** root plus `apps/web` and `apps/api` (**R**), or root only?
2. **Agents and skills:** the two agents and six skills in D.2 and D.3 (**R**)? Drop `record-decision` or any other? If your fifteen-skill list has candidates not covered, paste it.
3. **Version in `pnpm add` (C1):** (a) the guard asks, and an older version is allowed when you approve, matching ADR 0009 (**R**); or (b) always deny, and add a dated amendment to ADR 0009 that supersedes "or a version already older than the gate". Under (b), cases like the `@ai-sdk/anthropic` one must be typed by you.
4. **Hooks:** the three scripts, dropping the four other uses (**R**)?
5. **Fail closed** with `onFailure: "block"` (**R**), or fail open with a warning, which means a broken guard guards nothing?
6. **Hook tests** in `tests/repo` plus the Turbo input (**R**), or a manual script outside CI?
7. **Lint and typecheck the hooks** by extending `lint:root`, `tsconfig.json` and Turbo inputs (**R**: yes), or rely on lint-staged?
8. **Auto mode:** leave it available and rely on deny rules, ask rules and hooks (**R**), or set `disableAutoMode` so that unmatched calls always prompt, at the cost of many more prompts?
9. **Bypass mode:** disable it in project settings (**R**)?
10. **Git and test asks:** the guard blocks all non-read-only git, including `fetch` (**R**)? Allow `pnpm test:integration` and `test:e2e` without a prompt (**R**: yes; they reset only their own test databases)?
11. **Attribution and git instructions:** set empty `attribution`, since you write the commits and history has no trailers (**R**)? Also set `includeGitInstructions: false`, which removes the conflicting commit instructions but also the git status snapshot (**R**: yes)?
12. **Existing ADRs:** `ask` on every edit (**R**), or no guard?
13. **Reaper exception (C2):** is the cross-organization read intended? If so, approve P6 now, or record it only in `apps/api/CLAUDE.md` as an open item (**R**: approve P6).
14. **API slice practice:** record "slices import each other's types only; wiring happens in `runtime.ts`" as a standing rule (**R**), or leave it descriptive?
15. **Placeholders (C3):** keep existing README-only slices and create no new ones (**R**, needs a dated ADR 0001 amendment), or leave the conflict recorded?
16. **Case visibility (ADR 0007):** confirm the role visibility assumption, or leave it marked as unconfirmed?
17. **Proposals P1–P5 and P7:** which, if any, belong in Step 2? **R:** none; they are application or CI changes for separate tasks.

## 10. Addendum (2026-12-03): sections the first audit did not have

The owner's task was not available on 2026-12-02. It asks for eight sections. Sections 1–9 above are unchanged and describe the repository as it was then.

| Required section                           | Where  |
| ------------------------------------------ | ------ |
| Documentation inventory                    | 2      |
| Current architectural principles           | 10.1   |
| Important product and security invariants  | 10.2   |
| Outdated or questionable conventions       | 3, 3.1 |
| Contradictory decisions                    | 4      |
| Code versus documented architecture        | 4      |
| Decisions requiring project-owner approval | 9      |
| Recommended documentation governance       | 10.3   |

Since the first audit: C2 is recorded by an [ADR 0007](../adr/0007-phase-2-backend.md) amendment and C3 by an [ADR 0001](../adr/0001-monorepo-layout.md) amendment. The finding in 3.1 that no convention has enough evidence to loosen predates the owner's report that recorded conventions block planned work. Four proposal documents under `docs/architecture/` were committed and deleted on 2026-12-03; they are treated as withdrawn.

### 10.1 Current architectural principles

| Principle                                                                                                 | Source         |
| --------------------------------------------------------------------------------------------------------- | -------------- |
| A modular monolith: one Next.js app, one Fastify API, one PostgreSQL. No microservices, brokers or queues | ADR 0001       |
| API vertical slices under `features/`, cross-cutting code under `platform/`                               | ADR 0001       |
| An acyclic package graph, isolated vendors, source exports, public entries                                | ADR 0002       |
| Shared shapes are inferred from Zod schemas in `contracts` and validated at runtime boundaries            | ADR 0002, 0009 |
| Services open transactions; repositories hold queries                                                     | ADR 0007       |
| Generative UI through a frozen envelope, a component catalog and a renderer; exports are only added       | ADR 0008       |
| Server Components for shells; data fetched in the browser; no route handlers, Server Actions or BFF       | ADR 0009       |
| The agent sits behind ports in `packages/agent`, the only importer of the AI SDK                          | ADR 0002, 0010 |
| Live run state comes from the event stream through the sequencer                                          | ADR 0011, 0012 |
| Environment variables are read only in `platform/config` and listed tooling files                         | ADR 0002       |

### 10.2 Product and security invariants

These differ from implementation conventions: breaking one harms users or data.

| Invariant                                                                                      | Mechanical check                              |
| ---------------------------------------------------------------------------------------------- | --------------------------------------------- |
| Every product query filters by `organizationId`; the stale-run sweep is the recorded exception | None; tests of current code                   |
| The agent proposes, a human approves, the server executes. The agent has no tool that acts     | None for new tools                            |
| Model output, tool results and customer text are untrusted data                                | None; nothing lints `dangerouslySetInnerHTML` |
| `audit_log` is append-only for the API's database role                                         | Database grants (ADR 0007)                    |
| A session write locks the session row; executor writes are fenced                              | Tests of current code (ADR 0011)              |
| No secret in the repository, a log or tool output                                              | Gitleaks, partly                              |
| Committed migrations are never edited                                                          | Claude Code file guard only                   |
| Public exports of `contracts`, `catalog` and `renderer` are only added, with approval          | Catalog snapshot only                         |
| The 24-hour release-age gate stays                                                             | CI step                                       |
| The owner runs every git command that writes                                                   | Claude Code guard and permissions             |

Tenant isolation is enforced in application code: no row-level security policy exists in `packages/db`. Execution of approved actions is not built yet (`apps/api/src/features/actions` holds only a README). Open: CSRF tokens are deferred to Phase 7, and case visibility by role is unconfirmed (ADR 0007).

### 10.3 Recommended documentation governance

1. Record a significant architecture decision in an ADR or a dated amendment.
2. Never rewrite an accepted ADR; append, or supersede with a new one.
3. Name what a new decision supersedes.
4. Describe what is implemented, and label anything planned.
5. Give each convention one source of truth and link to it.
6. Do not repeat instructions across `CLAUDE.md`, agents, skills and guides.
7. A proposal binds nobody until the owner approves it.

A short living document, `documentation-governance.md`, should hold the authority order and these practices, with a repository test for broken links, missing paths and stale catalogs. This audit stays a dated record.

## 11. Addendum (2026-12-03): changes to the environment

Sections 1–10 stay as written. The owner's task and decisions replace parts of the section 6 design.

| Earlier design                                            | Now                                                                                                                          |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| D.1: six authority levels, with recorded decisions on top | Five levels from the owner's task, and the owner-directed override ([documentation governance](documentation-governance.md)) |
| D.2: two reviewing agents                                 | Seven agents; `security-reviewer` is now `security-engineer` ([catalog](agent-catalog.md))                                   |
| D.3: six skills                                           | The six, fifteen engineering skills, command skills and five vendored ones ([catalog](skill-catalog.md))                     |
| D.4: guards only                                          | Also session orientation, formatting of the edited file and a validation reminder ([hooks](hooks-and-permissions.md))        |
| D.5: edits to guards and enforcement files ask            | Also edits to agents, skills and every `CLAUDE.md`                                                                           |
| D.6: no catalogs, governance or hook documents            | All of them exist, and `tests/repo/src/claude-docs.test.ts` checks them                                                      |
| 3.1: no convention has enough evidence to loosen          | Folder depth is 4, features hold what they need, and query files may be split (amendments to ADR 0001 and ADR 0009)          |

Still open from what this task touched: `apps/api/src/features/actions/README.md` and `apps/api/src/features/usage/README.md` describe planned slices with a `schema.ts`, while request and response schemas live in `@caselens/contracts`.

2026-12-25: by the owner's decision, three of the five vendored skills in row D.3 were removed: `vercel-react-best-practices`, `vercel-composition-patterns` and `web-design-guidelines` ([third-party skills](third-party-skills.md#removed)).
