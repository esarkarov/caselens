# CaseLens architecture assessment

- Date: 2026-12-03. Status: **Stage 1 proposal for owner review.** Nothing here is approved or applied.
- Assessed tree: `39bf4a6` on `main`, with an unrelated unstaged change to `.prettierignore`. Phases 1 to 5 are built; Phase 6 (approvals and server-side execution) is next.
- Companions: [target architecture](target-architecture.md), [decision register](architecture-decision-register.md), [migration roadmap](architecture-migration-roadmap.md).
- Authority: this document proposes. Where it disagrees with an accepted ADR or a `CLAUDE.md`, the record holds until the owner decides ([documentation governance](../claude-code/documentation-governance.md)).
- This version includes corrections from the challenge by the `software-architect` and `security-engineer` agents ([register, section E](architecture-decision-register.md#e-what-the-review-changed)); their findings were checked against the code before use.
- **Note (2026-12-28):** what this assessment says about web folders is history. [ADR 0016](../adr/0016-web-responsibility-folders.md) and the [web architecture](frontend/README.md) replace it.

**Labels.** Every finding carries one: **[V]** verified observation (read in code or produced by a command named in section 1), **[J]** architectural judgment, **[R]** recommendation, **[A]** assumption, **[U]** unverified concern.

## 1. Executive summary

CaseLens is a small, coherent modular monolith: 43 non-test source files in 10 API slices, 17 in 3 web features, and 8 packages with an enforced, acyclic graph. The structure the task proposes to evaluate (feature `api/`, `hooks/`, `model/`, `services/`, `types/`, `utils/` folders; backend `controllers/`, `dto/`, `mappers/`, `repositories/`; `widgets/` and `entities/` layers) **would hold almost nothing**: section 6 counts the files that would fill each folder, and most counts are zero or one. The existing "feature holds what it needs" rule (ADR 0001 and ADR 0009 amendments of 2026-12-03) fits the code and should stay.

The architecture needs no reorganization. It needs four small seams tightened, because Phase 6 multiplies the call sites that today rest on convention:

1. **Response shaping is a per-route habit.** Every route parses its response through a non-strict contracts schema, which strips server-only fields at every declared object level, but not inside JSON-typed fields. Nothing makes a new route do so (P-01, P-13).
2. **The session-lock-first rule has seven hand-written call sites** and Phase 6 adds at least four writers (P-02).
3. **Services validate internal input with the HTTP helper** and load Better Auth transitively through `platform/http` (P-03).
4. **Routes can reach the reaper and shutdown by type** (P-04).

The decisions Phase 6 cannot start without are product and security questions, not structure: idempotency for actions, a two-phase execution state, self-approval, case visibility, server-bound action arguments and CSRF for the first routes with external effects (decision register, D-14 to D-17, D-23, D-25).

## 2. Scope, method and evidence

Read: every ADR with its amendments, the root and nested `CLAUDE.md`, [architecture principles](../claude-code/architecture-principles.md), [documentation governance](../claude-code/documentation-governance.md), the [documentation audit](../claude-code/documentation-audit.md) (reused as evidence, not redone), [frontend architecture](../frontend-architecture.md), the PRD (text extracted from the PDF; sections 3, 5.4, 7, 8, 9.5 and 10), all API composition and platform files, every API route, service and repository named below, the web pages, features and shared modules, the public entries of all eight packages, `.dependency-cruiser.cjs`, the ESLint preset, `tests/repo/src/web-conventions.test.ts` and the CI workflow.

Commands run (all read-only):

| Command                                                                                       | Result                                                                                                                |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:boundaries`                                                                       | Passed: "Boundary check passed (apps, packages, tests)."                                                              |
| `depcruise apps/api/src` with the repository config, tests excluded, JSON to a scratch folder | 131 modules, 0 violations. Edge summary in section 7                                                                  |
| Greps over `apps/api/src`, `apps/web/src`, `packages/*/src`                                   | Cross-feature imports, `lockSession` sites, `parseInput` users, `idempotency`, mappers, inline Zod schemas, row types |
| `node` check of Zod 4 `z.object().parse` on extra keys                                        | Unknown keys are stripped, including in nested objects                                                                |
| Static count of tests                                                                         | 11 Playwright tests; 172 `it`/`test` call sites in 16 integration suites (expansions of `it.each` not counted)        |

Official documentation consulted, all read on 2026-12-03, is listed in the [target architecture, section 16](target-architecture.md#16-references).

### 2.1 Prior art: the four deleted documents

Four documents under `docs/architecture/` were added in `9d42296` and deleted in `1cefae5`. They were read as prior art only, and each claim used here was re-checked in code.

| Kept (re-verified)                                                                               | Rejected or changed, and why                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Strengths: acyclic enforced graph, vendor isolation, event log ordering, executor fencing        | It assumed the three-folder depth limit; that is now four (ADR 0001 amendment)                                                                                                       |
| Session-lock call sites (F-01); the typed lock token idea                                        | It did not evaluate the task's patterns, directories or DTO question at all; this assessment does (sections 6, 8)                                                                    |
| Services importing `platform/http`, which loads Better Auth (F-04)                               | Its seven-file split of `runs` (T-02) is more churn than the evidence supports; narrowing the route type and making the sweep scope explicit is enough (P-04)                        |
| `idempotency-key` header ignored by the API (F-05); the two-phase action design questions (F-06) | Its pre-Phase-6 sequence put structural work ahead of owner product decisions; here only decisions are required before Phase 6 and the code steps are sequenced against Phase 6 work |
| Single-instance and capacity notes (F-07, F-11), packaging traps (F-09)                          | Kept only as unverified concerns for Phases 7 and 8; they are outside the structural question this task asks                                                                         |
| Leftover `PACKAGE_NAME` wiring (F-13); hand-written server shapes (F-14)                         | Its response-shape analysis missed that contracts schemas strip fields and that this is the actual leak guard (P-01)                                                                 |

## 3. Repository and monorepo

TypeScript files under each `src/` that git tracks; test files counted apart (`git ls-files`):

| Unit                 | Source files (+ test files) | Responsibility as built                                                                                                     |
| -------------------- | --------------------------: | --------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`           |                   70 (+ 22) | Fastify process: composition root, `platform/`, 10 feature slices (43 files), 8 scripts, 7 test-support files in `testing/` |
| `apps/web`           |                   29 (+ 10) | Next.js 16.4.6 App Router: three routes and a dev gallery, three features (17 files), `shared/`                             |
| `packages/contracts` |                    16 (+ 4) | Zod schemas and inferred types; also `PHASE_TOOLS` and other run policy tables                                              |
| `packages/catalog`   |                    14 (+ 7) | 16 component definitions, validation, patch reducer, fallback, JSON Schema export                                           |
| `packages/renderer`  |                   18 (+ 10) | Surface store, registry, 16 React components, `safeHref`, session sequencer                                                 |
| `packages/agent`     |                    12 (+ 6) | `AgentRunner`, four ports, toolbox, prompts, SDK and fake runners, scripted test models                                     |
| `packages/db`        |                     6 (+ 1) | Drizzle schema, three migrations, client, admin and role bootstrap, `LISTEN`/`NOTIFY`                                       |
| `packages/fixtures`  |                     2 (+ 1) | Synthetic organizations, users, cases, policies, business data                                                              |
| `packages/evals`     |                           1 | Empty shell (`PACKAGE_NAME` only)                                                                                           |
| `packages/config`    |               — (no `src/`) | ESLint, Prettier, Vitest and TypeScript presets in top-level folders                                                        |

- **[V]** One pnpm workspace (`apps/*`, `packages/*`, `tests/*`), Turborepo tasks, exact pins and one version per dependency, all asserted by `tests/repo/src/root-scripts.test.ts` (ADR 0001, ADR 0004).
- **[V]** Packages export TypeScript source through `exports: { ".": "./src/index.ts" }` (ADR 0002). Turborepo's documentation calls these "Just-in-Time" packages, compiled by their consumer, with no build step to cache; that is the documented trade-off and it holds here.
- **[V]** The allowed graph is one table, `ALLOWED_WORKSPACE_DEPS` in `.dependency-cruiser.cjs:7-29`, and it matches PRD 7.3.
- **[J]** Package boundaries are logical. Each package exists for a boundary that is real: a vendor (`agent`, `db`), a contract two apps share (`contracts`, `catalog`), a runtime that must not depend on either app (`renderer`). No package should be split, merged or moved now.
- **[V]** `packages/evals` is an empty shell, so ADR 0008's rule "adding a component requires an eval case that fails without it" has no mechanism yet. This is Phase 7 scope.

## 4. Current frontend architecture (`apps/web`)

```text
src/app/        layout.tsx, page.tsx, (auth)/sign-in, (app)/cases, (app)/cases/[caseId], dev/components (dev-only gallery)
src/features/   auth (4 files), cases (3), workspace (10); approvals, audit, settings, usage hold a README only
src/shared/     api-client (2), lib (providers.tsx), sse (open-event-source.ts), ui (README only)
```

- **[V]** Pages and the root layout are Server Components; nine modules carry `'use client'`, all of them feature components, hooks, `Providers` or the gallery. Pages only import a feature entry and render it (`app/(app)/cases/page.tsx`, `app/(app)/cases/[caseId]/page.tsx`).
- **[V]** Server data is fetched in the browser through TanStack Query and `shared/api-client` (Axios with the fetch adapter, ADR 0009 amendment). Every response is parsed with a contracts schema; a mismatch raises `ApiContractError`, which `Providers` never retries.
- **[V]** Live run state comes from the event stream through the renderer's sequencer. The connection state machine is a plain module, `features/workspace/session-stream.ts` (237 lines, no React), bound to React by `use-session-stream.ts`. Only `shared/sse/open-event-source.ts` constructs an `EventSource`.
- **[V]** Cross-feature imports, all through `index.ts`: `cases → auth` (`RequestProblem`), `workspace → auth` (`RequestProblem`), `workspace → cases` (`useCase`).
- **[J]** `RequestProblem` (`features/auth/components/request-problem.tsx`) renders any `ApiError` as a message. It is not about authentication, and its two consumers are other features. It is shared UI living in the wrong feature.
- **[V]** The primary button class string is duplicated in `features/auth/components/sign-in-form.tsx:67` and `features/workspace/components/run-controls.tsx:25`. `shared/ui` is still README-only.
- **[V]** `features/workspace/queries.ts` (108 lines) serves five resources: session, snapshot, run commands, dataset pages and policies. The policy and dataset reads exist for the renderer host (`use-renderer-host.ts`).
- **[V]** First load is sequential: the snapshot query is `enabled` only after the session id arrives (`features/workspace/components/case-workspace.tsx:18`). **[U]** Whether this matters is unmeasured; PRD 9.6 targets are calibrated in Phase 7.
- **[V]** No `error.tsx`, `not-found.tsx` or `loading.tsx` exists yet; ADR 0009 defers them to Phase 6 screens.
- **[V]** Next.js itself is "unopinionated about how you organize and colocate your project files" and calls `components` and `lib` "generalized placeholders" (bundled Next 16.4.6 docs, project structure). The task's frontend tree is therefore a choice, not a framework requirement.

## 5. Current backend architecture (`apps/api`)

### 5.1 Composition

- **[V]** `main.ts` is the process entry: config, logger, database handle, Better Auth, `createAgentRuntime`, `buildApp`, listen, reaper, signal handlers (`main.ts:23-63`).
- **[V]** `runtime.ts:37-80` creates every feature service by hand and passes each the others it needs as `Pick<…>` types. `app.ts:63-132` registers hooks and routes, the product routes in one protected scope (`:117-132`): `onRequest` origin check, `preHandler` principal resolution, then each feature's route plugin with its services as plugin options. No DI container, no Fastify decorators for services (only `principal` on the request and `eventStreams` on the instance).
- **[J]** This is dependency injection by explicit composition, which the [architecture principles](../claude-code/architecture-principles.md) ask for. Fastify's own documentation does not prescribe an application folder structure; it describes encapsulation and plugins. The code uses plugins for routes and plain functions for everything else, which is the simplest fit.

### 5.2 Slices

| Slice           | Files (non-test)                                                                                      | Routes                                      | Depends on (type-only imports)                                            |
| --------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------- |
| `audit`         | index, service, repository                                                                            | none                                        | none                                                                      |
| `cases`         | index, routes, service, repository, `case-data.ts`                                                    | `GET /cases`, `GET /cases/:caseId`          | none                                                                      |
| `datasets`      | index, routes, service, repository                                                                    | `GET /sessions/:id/datasets/:dsId`          | cases, sessions                                                           |
| `events`        | index, routes, service, repository, `feed.ts`, `gateway.ts`, `stream.ts`                              | `GET /sessions/:id/events` (SSE)            | sessions                                                                  |
| `organizations` | index, service, repository                                                                            | none                                        | none                                                                      |
| `policy`        | index, routes, service, repository                                                                    | `GET /policies`, `GET /policies/:versionId` | none                                                                      |
| `runs`          | index, routes, service (587 lines), repository (322), `executor.ts` (615), `messages.ts`, `redact.ts` | messages, cancel, retry                     | audit, cases, datasets, events, organizations, policy, sessions, surfaces |
| `sessions`      | index, routes, service, repository                                                                    | `POST /cases/:caseId/session`               | cases                                                                     |
| `snapshots`     | index, routes, service                                                                                | `GET /sessions/:id/snapshot`                | events, runs, sessions, surfaces                                          |
| `surfaces`      | index, service, repository                                                                            | none                                        | events, sessions                                                          |

- **[V]** Every cross-feature import is `import type` from the other slice's `index.ts`. No slice holds another's instance except through what `runtime.ts` passes in.
- **[V]** Layering inside a slice is consistent: a route parses input (`parseInput` with a contracts schema), resolves the principal (`principalOf`), calls the service, and parses the result with a contracts schema; the service authorizes, opens transactions and maps rows; the repository holds Drizzle queries and takes `organizationId` first.
- **[J]** `runs` is the orchestrator and is large, but cohesive: start, cancel, retry, reaper, shutdown, executor registry, and the executor's phase machine. Its size is a readability cost, not a boundary defect.

### 5.3 `platform/`

| Module             | Holds                                                                                                                                       | Imports                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `platform/config`  | the only `process.env` reader; Zod-validated config                                                                                         | zod                            |
| `platform/auth`    | Better Auth (only importer), `AuthPort`, `authenticate`, `principalOf`, the auth mount                                                      | better-auth, `platform/errors` |
| `platform/errors`  | `AppError`, factories, the error envelope and handler                                                                                       | contracts types                |
| `platform/http`    | `API_PREFIX`, origin hook, health and `/me` routes; re-exports `parseInput` and cursors                                                     | **`platform/auth`**, errors    |
| `platform/logging` | Pino logger, request ids, redaction                                                                                                         | pino                           |
| `platform/db`      | README only; it says the handle is injected into `buildApp`, "which creates the feature services". **[V] Stale:** `runtime.ts` creates them | —                              |
| `platform/tracing` | README only; OpenTelemetry deferred to Phase 7                                                                                              | —                              |

- **[V]** `platform` never imports a feature (graph in section 7). Nothing enforces that.
- **[J]** `platform` is a precise name here: application-wide technical capabilities that features use, each isolating one concern or vendor. It is not a dumping ground, and renaming it to `infrastructure` would be churn for no gain. Its one defect is that `platform/http` mixes two responsibilities: transport wiring (prefix, origin hook, health, `/me`) and input validation helpers used by services (P-03).

### 5.4 Transactions, tenancy, errors, background work

- **[V]** Services open transactions; repositories hold queries and accept an `Executor` so they run inside a caller's transaction. The session row lock (`sessions.lockSession`, `SELECT … FOR UPDATE`) is taken by hand at `runs/service.ts:234`, `:297`, `:386`, `:471`, `runs/executor.ts:169`, `surfaces/service.ts:78`, `:107`, and implicitly by `sessions.reserveNextSeq` (`sessions/service.ts:94`).
- **[V]** `AppError` carries an `ErrorCode` and an HTTP status; one handler maps everything to the `ErrorEnvelope` (`platform/errors/index.ts`).
- **[V]** Background work is in-process: the stale-run reaper timer (`runs.startReaper`, started in `main.ts`), executors, the `LISTEN` connection. No queue, as PRD 5.4 decides.
- **[V]** The API ignores idempotency headers: `apps/api/src` contains no reference to idempotency, while the web client sets `idempotency-key` when given one (`shared/api-client/index.ts:150`). Only `POST /sessions/:id/messages` is idempotent, through `clientMsgId` and a unique constraint.

## 6. The task's proposed directories, measured against the code

For each proposed directory: the existing files that would live there, its responsibility, and a verdict. No verdict sets a numeric threshold: a first draft did, and the review showed the numbers conflicted with `CLAUDE.md` and ADR 0001 and were already exceeded by code that reads well (register, D-01).

### 6.1 Web feature directories

| Proposed                                    | Files that would move there today                                                    | Verdict                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `ui/`                                       | 7 components, already in `components/`                                               | **Reject the rename.** `components/` holds the same thing under the recorded name                           |
| `api/`                                      | 3 `queries.ts` (one per feature, 22 to 108 lines)                                    | **Reject.** One file per feature; `queries.ts` already names the responsibility                             |
| `hooks/`                                    | 2 non-query hooks, both in `workspace`                                               | **Reject.** Root `CLAUDE.md` forbids a generic `hooks` folder; `use-<x>.ts` beside the code                 |
| `model/`                                    | 1 (`session-stream.ts`)                                                              | **Reject.** A named module states more than `model/`                                                        |
| `services/`                                 | 0                                                                                    | **Reject.** No web code orchestrates beyond a query or mutation; also a forbidden name (ADR 0001 amendment) |
| `types/`                                    | 0. Wire types come from contracts; local types sit with their code                   | **Reject**                                                                                                  |
| `utils/`                                    | 0                                                                                    | **Reject**                                                                                                  |
| `validation/`                               | 0. No form has a schema; `zod` is not a web dependency (ADR 0009, deferred)          | **Defer** to the first form schema contracts should not own; then one `<form>-schema.ts` file, not a folder |
| `constants/`, `config/`, `lib/`, `mappers/` | 0 each; label maps live in their component (`run-controls.tsx`, `investigation.tsx`) | **Reject**                                                                                                  |

### 6.2 Web top-level directories

| Proposed                                   | Files today                                                        | Verdict                                                                                                                |
| ------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `widgets/`                                 | 0. `CaseWorkspace` composes three features and is itself a feature | **Reject.** Pages in `app/` compose feature entries; revisit only if two pages need the same multi-feature composition |
| `entities/`                                | 0. Entity shapes are contracts types                               | **Reject**                                                                                                             |
| `shared/ui`                                | 1 candidate now (`RequestProblem`), 1 duplicated button style      | **Adopt in Phase 6** with the first Radix primitive (README already present)                                           |
| `shared/api`                               | = `shared/api-client` (2 files)                                    | **Reject the rename**                                                                                                  |
| `shared/lib`                               | 1 (`providers.tsx`)                                                | **Keep** as is                                                                                                         |
| `shared/hooks`, `types`, `utils`, `config` | 0 each                                                             | **Reject** until a second consumer exists (frontend architecture, "Shared")                                            |
| `apps/web/tests/`                          | 0. Unit tests are colocated; browser flows live in `tests/e2e`     | **Reject**                                                                                                             |

### 6.3 API feature directories

| Proposed            | Files that would move there today                                                                                                                                                                                                       | Verdict                                                                                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `controllers/`      | 0 distinct. Route handlers are 3 to 10 lines: parse, call, parse (`cases/routes.ts:13-21`)                                                                                                                                              | **Reject.** A controller would hold nothing a route does not                                                                             |
| `routes/`           | 7 `routes.ts`, 19 to 73 lines                                                                                                                                                                                                           | **Reject** as a folder                                                                                                                   |
| `dto/`, `schemas/`  | 0. Request and response schemas are in contracts. 8 internal Zod schemas sit beside their use (`StartRunInput`, `AuditEntryInput`, `AppendEventInput`, `CreateDatasetInput`, `CaseCursor`, `RowCursor`, `ResumeHeaders`, `EventNotice`) | **Reject.** See section 9                                                                                                                |
| `mappers/`          | 5 functions, 8 to 20 lines, beside their service (`toCase`, `toSession`, `toRunSummary`, `toSummary`, `toServerEvent`)                                                                                                                  | **Reject** as a folder; keep the functions beside the code that owns the row                                                             |
| `models/`, `types/` | 10 row types (`typeof table.$inferSelect`, one per repository) and 2 hand-written server shapes (`Session`, `RunSummary`)                                                                                                               | **Reject.** Row types belong to the repository that reads them                                                                           |
| `repositories/`     | 9 `repository.ts`; the largest (`runs`, 322 lines) covers `runs`, `messages`, `tool_executions`                                                                                                                                         | **Reject** the folder; allow `<resource>-repository.ts` beside it when one file is hard to read and its tables have separate consumers   |
| `services/`         | 10 `service.ts`                                                                                                                                                                                                                         | **Reject** (forbidden name); split a large service into named modules instead (P-04)                                                     |
| `utils/`            | 2 candidates, both already named for what they do (`runs/redact.ts`, `runs/messages.ts`)                                                                                                                                                | **Reject**                                                                                                                               |
| `domain/`           | Pure rules today: case visibility (`cases/service.ts:26-32`), run ending and phase sequence (inside `runs/executor.ts`)                                                                                                                 | **Reject the folder.** Put a pure rule in a named module (Phase 6: `decide-action.ts`); the fourth folder level adds no layer (ADR 0001) |

### 6.4 API top-level directories

| Proposed                                     | Today                                                          | Verdict                                                                                                                    |
| -------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `platform/auth`, `config`, `http`, `logging` | Exist                                                          | **Keep**                                                                                                                   |
| `platform/database`                          | `platform/db`, README only; wiring lives in `main.ts`          | **Reject the rename.** Correct its stale README (decision D-13)                                                            |
| `platform/observability`                     | `platform/tracing`, README only                                | **Defer** to Phase 7; keep the existing name                                                                               |
| `platform/validation`                        | Not proposed by the task; 4 functions now in `platform/http`   | **Reject.** They parse requests and belong in `http`; move `meRoutes` to `platform/auth` instead (P-03, D-05)              |
| `shared/`                                    | 0 candidates                                                   | **Reject.** `platform` is the shared technical layer; business code shared by two slices goes through a slice's `index.ts` |
| `tests/`                                     | Integration suites live in `src/testing` (16 suites + harness) | **Reject the move**; see section 10                                                                                        |

## 7. Dependency graph and boundaries

Edges between API areas, from the dependency-cruiser JSON (tests excluded; `type` means every import on that edge is `import type`):

```text
features → features (all type-only):
  runs → audit, cases, datasets, events, organizations, policy, sessions, surfaces
  snapshots → events, runs, sessions, surfaces
  surfaces → events, sessions        datasets → cases, sessions
  events → sessions                  sessions → cases
features → platform (value): every routes.ts → auth, http; services → errors;
  audit, cases, datasets, events, runs services → http (parseInput, cursors)
platform → platform: http → auth, errors; auth → errors; logging → config (type)
platform → features: none
composition root: main → app, runtime, server; app, runtime → features (value)
```

### 7.1 What enforces what

| Rule                                                                                       | Kind                           | Enforced by                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------ | ---------------------------------------------------------------- |
| Workspace graph (10 rules from `ALLOWED_WORKSPACE_DEPS`)                                   | Enforced                       | `.dependency-cruiser.cjs:47-56`                                  |
| AI SDK only in `agent`; Drizzle and `pg` only in `db`; Better Auth only in `platform/auth` | Enforced (direct imports only) | `.dependency-cruiser.cjs:69-90`                                  |
| `contracts` imports only Zod; `catalog` no React; renderer browser-only; API no UI         | Enforced                       | `.dependency-cruiser.cjs:91-126`                                 |
| `web` imports `catalog` for types only; root layout never reaches Axios, Zod or contracts  | Enforced                       | `.dependency-cruiser.cjs:127-141`                                |
| API and web features only through `index.ts`; web `app → features → shared`                | Enforced                       | `.dependency-cruiser.cjs:142-182`                                |
| No route handlers or `app/api/` in the web app                                             | Enforced                       | `.dependency-cruiser.cjs:183-196`                                |
| Public package entry only; no relative cross-package; no cycles; no undeclared dependency  | Enforced                       | `.dependency-cruiser.cjs:197-245`                                |
| The checker itself                                                                         | Enforced                       | `tests/repo/src/boundaries.test.ts` (generated fixture monorepo) |
| Env access only in `platform/config` and three tooling files                               | Enforced                       | `packages/config/eslint/index.js:16-58`                          |
| No `../../` in `apps/web/src`                                                              | Enforced                       | `packages/config/eslint/index.js:140-151`                        |
| kebab-case and at most 4 folders, **`apps/web/src` only**                                  | Enforced                       | `tests/repo/src/web-conventions.test.ts`                         |
| Catalog JSON Schemas (Gate A)                                                              | Enforced                       | `packages/catalog/src/json-schema.test.ts`                       |
| API features import each other's **types only**                                            | Convention                     | none (the rule checks `index.ts`, not type-ness)                 |
| `platform` never imports a feature                                                         | Convention                     | none; true today                                                 |
| Services never import `platform/http` or `platform/auth`                                   | Not a rule                     | false today (P-03)                                               |
| Every route response passes through a contracts schema                                     | Convention                     | none (P-01)                                                      |
| Session lock first; executor writes fenced; `organizationId` in every query                | Convention                     | integration tests of current code                                |
| Additive-only exports of `contracts` and `renderer` (Gate A)                               | Convention                     | review (ADR 0008)                                                |
| No Server Actions (`'use server'`); no `dangerouslySetInnerHTML`                           | Convention                     | none                                                             |
| Depth and naming outside `apps/web/src`                                                    | Convention                     | none (ADR 0001 amendment says so)                                |

- **[V]** `better-auth-only-in-platform-auth` checks direct imports. Because `platform/http/index.ts:4` imports `platform/auth`, any module importing `platform/http` loads Better Auth at runtime; five services do.
- **[J]** The graph is healthy. The gaps worth closing are the two conventions that are already true and cheap to enforce (`platform` never imports features; services stay below HTTP once P-03 is done).

## 8. Testing architecture

| Level                    | Where                                                                                                                     | State                                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Unit (packages)          | colocated `*.test.ts`                                                                                                     | **[V]** Every package has tests; catalog has property tests and snapshots                                                     |
| Unit (API)               | `app.test.ts`, `server.test.ts`, `runtime.test.ts`, `platform/config`, `platform/logging`, `features/runs/reaper.test.ts` | **[V]** No service or repository unit tests; business rules are tested through PostgreSQL                                     |
| Integration (PostgreSQL) | `apps/api/src/testing/*.int.test.ts`, 16 suites                                                                           | **[V]** Isolation, authorization, locks, fencing, stream, migrations, routes. 243 tests per the owner's baseline (not re-run) |
| Component (web)          | colocated `*.test.tsx` with Testing Library                                                                               | **[V]** sign-in form, case list, investigation, session stream, renderer host, api-client                                     |
| End to end               | `tests/e2e`, Playwright                                                                                                   | **[V]** 11 tests: smoke 3, gallery 2, runs 6 against `next start`                                                             |
| Architecture             | `tests/repo`                                                                                                              | **[V]** Boundary checker with fixtures, root scripts, images, web conventions, Claude Code files                              |
| Contract                 | catalog snapshots only                                                                                                    | **[V]** No export snapshot for `contracts` or `renderer`                                                                      |

- **[J]** Integration suites live together in `src/testing` because they share a database harness and cross several slices. That contradicts "tests beside the code" only on the surface: they are scenario tests of the API, not tests of one module. Keep them there. Pure rules added in Phase 6 (`decideAction`, limit logic; PRD 9.5 lists them as unit scope) should get colocated unit tests.
- **[V] Characterization gaps** that matter for the migration:
  1. Only one assertion checks that a response omits server fields (`run-routes.int.test.ts:101`, budgets on a nested run). No test pins the full shape of each route's response, at every depth and for every success status.
  2. `runs/executor.ts` has no unit tests, and `runs/service.ts` has one unit suite for its reaper (`features/runs/reaper.test.ts`); the rest is covered only by suites that need PostgreSQL (`runs`, `executor-fence`, `run-locks`, `reaper-scope`, `sdk-runs`, `run-routes`).
  3. `features/workspace/components/case-workspace.tsx` and `features/auth/components/request-problem.tsx` have no direct test.
  4. Nothing snapshots the export lists of `contracts` and `renderer`.

## 9. API contracts and DTOs

### 9.1 How data moves today (verified, `GET /cases/:caseId`)

| Step       | Code                                                                    | Shape                                                        |
| ---------- | ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| Repository | `cases/repository.ts:34-41`, `findById(organizationId, caseId)`         | `CaseRow = typeof cases.$inferSelect` (Drizzle row, `Date`s) |
| Service    | `cases/service.ts:65-70`, `getVisible`; visibility; `toCase` (`:11-24`) | contracts `Case` type, ISO strings                           |
| Route      | `cases/routes.ts:18-21`, `Case.parse(...)`                              | contracts `Case`, unknown keys stripped                      |
| Web        | `features/cases/queries.ts:18-22`, `apiGet(path, Case)`                 | contracts `Case`, parsed again in the browser                |

### 9.2 Findings

- **[V]** Requests: every route parses params, query and body with a contracts schema (`parseInput`).
- **[V]** Responses: every route parses its result with a contracts schema, or calls a service that does (`snapshots/service.ts:31`). The event stream re-validates each stored event (`events/service.ts:46-49`, used by `stream.ts:150`).
- **[V]** Contracts response schemas are `z.object`, which **strips unknown keys** (checked with Zod 4 in `node`). That strip is what keeps server-only fields out of responses today: `sessions/service.ts` returns `organizationId` and `createdBy`, `runs/service.ts` returns `model`, `budgets`, token counts and `costMicros`, and the route's `parse` removes them.
- **[V]** The strip stops at `z.record`. `JsonObject` (`packages/contracts/src/datasets.ts:20`) types dataset rows and audit `details`; audit details hold `model` and token counts (`runs/service.ts:333`, `runs/executor.ts:514-521`). No route returns audit details today; Phase 6's `GET /audit` would, unprojected (P-13).
- **[V]** Fastify picks a response schema by status code and serializes an undeclared status with `JSON.stringify` (`fastify/lib/reply.js:1086-1092`, read in `node_modules`, not run). `POST /sessions/:id/messages` answers `200` or `202` (`runs/routes.ts:36`), so a response schema declared for `200` alone would not cover the common path.
- **[V]** Fastify response schemas (`schema.response`) are not used, so Fastify serializes whatever a handler returns. Fastify's documentation says an output schema can "help prevent accidental disclosure of sensitive information".
- **[J] P-01:** the leak guard is real but rests on every route remembering one call. Phase 6 adds roughly ten routes (interactions, actions, approvals list and decision, log, audit, usage, members list and update, an effect-summary read). One forgotten `parse` returns a raw service object.
- **[V]** Server shapes `Session` (`sessions/service.ts:8`) and `RunSummary` (`runs/service.ts:50`) are hand-written interfaces that repeat the contracts fields and add server-only ones. ADR 0002 rule 4 asks for derived types. **[J]** Low risk, but they will drift.
- **[J]** A backend DTO layer would duplicate contracts: the request DTO is the contracts request schema, the response DTO is the contracts response schema, the persistence model is the Drizzle row type, and the mapping is one function per entity beside the service. The application input and output models are the service signatures, typed with contracts types plus `Principal`. Nothing is missing that a `dto/` folder would add.

## 10. Security and tenant isolation

- **[V]** Repositories take `organizationId` first and filter on it; composite foreign keys `(organization_id, parent_id)` stop cross-tenant children (ADR 0007). The one recorded exception is `findStale` (`runs/repository.ts:189`) for the process reaper, guarded by a text test (`runs/reaper.test.ts`) and `reaper-scope.int.test.ts`.
- **[V]** A foreign, hidden or missing case or session gives the same `404` (`sessions/service.ts:83-92` converts a case `not_found` to a session `not_found`). One exception in the message, not the status: `datasets/service.ts:91-92` answers "Session not found" for a missing session and "Case not found" for a hidden one (P-15).
- **[V]** Authorization is in services, which receive the `Principal`; routes never decide. `admin` gets `403` on case routes (`cases/service.ts:26-28`).
- **[V]** The agent has no acting tool; tool inputs are strict and carry no ids (ADR 0010). Model output is validated three times (ADR 0008). No `dangerouslySetInnerHTML` exists, but nothing lints for it.
- **[V]** `runsRoutes` receives the whole `RunsService` (`app.ts:126`), whose public object includes `reapStaleRuns`, `startReaper` and `shutdown` (`runs/service.ts:509-583`). ADR 0007's amendment records this limit. `reapStaleRuns(scope: { organizationId?: string } = {})` (`runs/service.ts:227`) sweeps every organization when the field is missing (P-16).
- **[V]** The session lock order matters for any insert with an FK to `sessions`, not only for writers that take the lock today: `events`, `datasets`, `audit_log`, `runs`, `messages` and `surfaces` all reference it (`packages/db/src/product-schema.ts`), and ADR 0011 traces the deadlock to the key-share lock such an insert takes.
- **[V]** The origin hook lets a mutating request without an `Origin` header pass (`platform/http/index.ts:18`); the CSRF token is deferred to Phase 7. Phase 6 adds the first routes with external effects (D-25).
- **[U]** The Better Auth mount forwards every `GET` and `POST` under `/api/v1/auth/*` (`platform/auth/http.ts:20-38`) with the organization plugin enabled. Which plugin endpoints answer, and what they return, was not checked (P-14).
- **[U]** The database pool is fixed at the default 10 (`packages/db/src/client.ts:28`; `main.ts:26` passes no size), shared by requests, executor transactions and per-stream rechecks. Unmeasured; a Phase 7 concern.
- **[U]** Production packaging: `tsup` bundles only `src/main.ts` (`apps/api/tsup.config.ts`), and migrations run through `tsx`, a dev dependency. Not tested; a Phase 8 concern.
- Open by record: CSRF token, CSP, rate limits and caps are Phase 7; case visibility by role is an unconfirmed assumption (ADR 0007).

## 11. Technical debt and inconsistencies

| ID   | Finding                                                                                                                                                                               | Label | Evidence                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------- |
| P-01 | Response shaping rests on a per-route `parse`; schemas strip silently                                                                                                                 | V, J  | section 9                                                                                                                    |
| P-02 | Session lock first is taken by hand at 7 sites plus `reserveNextSeq`; Phase 6 adds writers                                                                                            | V, J  | section 5.4                                                                                                                  |
| P-03 | Services validate internal input with `parseInput(…, 'body')`, so a programming error answers `400 validation_failed: Invalid request body`; `platform/http` pulls in `platform/auth` | V     | `audit/service.ts:26`, `datasets/service.ts:42`, `events/service.ts:57`, `runs/service.ts:274`; `platform/http/index.ts:4-7` |
| P-04 | Routes can call the reaper and shutdown by type; `runs/service.ts` mixes request commands with process maintenance                                                                    | V     | `app.ts:126`, `runs/service.ts:453-587`                                                                                      |
| P-05 | `RequestProblem` is shared UI inside `features/auth`; button styles duplicated                                                                                                        | V, J  | section 4                                                                                                                    |
| P-06 | `workspace/queries.ts` holds policy reads that the Phase 6 `/policies` screen will also need                                                                                          | V, J  | section 4; PRD 3.4                                                                                                           |
| P-07 | Hand-written `Session` and `RunSummary` repeat contracts fields                                                                                                                       | V     | section 9.2                                                                                                                  |
| P-08 | `platform` never importing features, and depth and naming outside the web app, are true but unchecked                                                                                 | V     | section 7.1                                                                                                                  |
| P-09 | The `idempotency-key` header is sent by the client and ignored by the API                                                                                                             | V     | section 5.4                                                                                                                  |
| P-10 | Leftover Phase 1 `PACKAGE_NAME` wiring in `main.ts:1-18` and `app/page.tsx:1-2`                                                                                                       | V     | as named                                                                                                                     |
| P-11 | `contracts` holds behaviour tables (`PHASE_TOOLS`, `READ_TOOLS`) beside schemas                                                                                                       | V, J  | `packages/contracts/src/runs.ts`; Gate A freezes them; leave, add no more                                                    |
| P-12 | `agent`'s public entry exports test models (`scriptedModel`, `failingModel`, `hangingModel`)                                                                                          | V, J  | `packages/agent/src/index.ts`; required because only `agent` may import `ai` (ADR 0010); leave                               |
| P-13 | The response parse does not strip inside `JsonObject` fields; Phase 6 audit reads would expose `model` and token counts                                                               | V, J  | section 9.2                                                                                                                  |
| P-14 | The Better Auth mount forwards every endpoint; its reachable set is not inventoried                                                                                                   | U     | section 10                                                                                                                   |
| P-15 | Datasets answers a hidden session with a different `404` message                                                                                                                      | V     | `datasets/service.ts:91-92`                                                                                                  |
| P-16 | The sweep's organization scope is an optional field; a missing value sweeps every tenant                                                                                              | V     | `runs/service.ts:227`, `runs/repository.ts:189`                                                                              |

## 12. ADR and documentation conflicts

The full traceability table is in the [decision register, section C](architecture-decision-register.md#c-traceability-of-existing-decisions). The conflicts that matter:

| Statement A                                                                                                 | Statement B                                                                                           | Ranking and consequence                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The task's template (`api/`, `hooks/`, `services/`, `types/`, `utils/`, `dto/`, `controllers/`, `widgets/`) | ADR 0001 amendment (2026-12-03): `utils`, `helpers`, `types`, `services` are not feature module names | Level 1 instruction versus level 4 record. The task asks for evaluation, not adoption; the evidence (section 6) supports the amendment, so no supersession is proposed |
| PRD 7.5.3 and 5.4: feature file set includes `schema`                                                       | Code and ADR 0001 amendment: schemas live in contracts                                                | Recorded departure. `features/actions/README.md` and `features/usage/README.md` still plan a `schema.ts`: stale                                                        |
| PRD 7.5.7: depth 3                                                                                          | ADR 0001 amendment: depth 4                                                                           | Recorded departure; the check covers `apps/web/src` only                                                                                                               |
| ADR 0001 amendment: depth "inside any `src/`"                                                               | `web-conventions.test.ts` checks only `apps/web/src`                                                  | The amendment says so itself; keep the scope, since extending it fails on `__snapshots__` and gains little (D-10)                                                      |
| ADR 0007 amendment, "Limits": routes can reach the sweep by type                                            | CLAUDE.md: "don't reach it from a request"                                                            | Consistent, enforced by text search; narrow types and an explicit sweep scope close it (P-04, D-07)                                                                    |
| `platform/db/README.md` and `apps/api/README.md`: `buildApp` creates the feature services                   | `runtime.ts:37-80` creates them; `app.ts` creates only snapshots                                      | Stale documents; code wins                                                                                                                                             |
| ADR 0007, _Query API_: `@caselens/db` exports `and`, `eq`, `gt`, `asc`, `desc`, `sql`                       | `packages/db/src/index.ts:3` also exports `inArray`, `isNotNull`, `lt`                                | Stale list; additive; correct by amendment                                                                                                                             |
| PRD 8.3 and 5.4: idempotency keys on mutating commands                                                      | API ignores the header; only messages are idempotent                                                  | Product requirement outranks code: Phase 6 must decide the mechanism (D-14)                                                                                            |

## 13. Strengths to preserve

1. An acyclic, mechanically enforced package and folder graph, with a tested checker.
2. Vendor isolation at four points (AI SDK, Drizzle and `pg`, Better Auth, environment).
3. Feature slices that depend on each other by type only, wired in one visible place.
4. Contracts as the single wire schema, validated on both sides, with a strip that keeps server fields of declared objects private.
5. The session event log: `seq` under a row lock, committed with its event, delivered by `NOTIFY` after commit; executor fencing by attempt.
6. An agent that cannot act, behind ports, with untrusted output validated three times.
7. A web app small enough that every rule in [frontend architecture](../frontend-architecture.md) is visible in the code.

## 14. Prioritized problems

| Rank | Problem                                                           | Why now                                                   | Roadmap step                            |
| ---- | ----------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------- |
| 1    | Phase 6 product and security decisions (D-14 to D-17, D-23, D-25) | They block the actions and approvals schema and contracts | M-0                                     |
| 2    | P-02 session lock by convention                                   | Phase 6 adds at least four session writers                | M-2, before Phase 6                     |
| 3    | P-01, P-13 response shaping by convention                         | Phase 6 adds about ten routes and the first audit read    | M-1, before Phase 6; projection in M-10 |
| 4    | P-08 unenforced true conventions                                  | Cheap now; harder after Phase 6 adds files                | M-1                                     |
| 5    | P-03 services load Better Auth                                    | Phase 6 adds services                                     | M-3, alongside                          |
| 6    | P-04, P-16 sweep reach and scope                                  | Phase 6 changes `runs` for interactions                   | M-4, alongside                          |
| 7    | P-14 Better Auth mount                                            | Phase 6 adds member management                            | M-8, alongside                          |
| 8    | P-05, P-06 web placement                                          | Fixed when Phase 6 builds `shared/ui` and `/policies`     | M-5, M-6, alongside                     |
| 9    | P-07, P-10, P-15                                                  | Hygiene                                                   | alongside, when touched                 |

## 15. Not proven locally

- `pnpm lint`, `typecheck`, `build`, `test:integration` and `test:e2e` were not run for this assessment; nothing in the application changed. The integration baseline (243) and e2e baseline (11) are the owner's figures; the e2e count matches a static count, the integration count was not reproduced.
- The Fastify serializer behaviour cited for D-03's deferred alternative (status lookup, fallback error handler) was read in the installed source, not run.
- The two reviewing agents read code only and ran nothing; each of their findings used here was checked by reading the cited code. How dependency-cruiser classifies an inline `import { type X }`, which Better Auth endpoints answer, and whether Zod 4 puts the input into issues were not checked.
- Pool pressure, first-load latency and two-process behaviour are reasoned from code.
- The PRD was read from text extracted from the PDF; table layout was partly lost, and the role table in 3.5 was read with that caveat.

Note (2026-12-25): the dev gallery described here was removed because the owner does not use it.
