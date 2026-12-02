# CaseLens architecture assessment

- Date: 2026-12-03. Status: **proposal for owner review**. Nothing in this document has been applied.
- Assessed commit: `3b1048a` (clean working tree at the start). Phases 1 to 5 are built; Phases 6 to 8 are not.
- Companion documents: [target architecture](target-architecture.md), [decision register](architecture-decision-register.md), [migration roadmap](architecture-migration-roadmap.md).

## 1. Scope and method

The assessment covers `apps/web`, `apps/api`, `packages/{contracts,catalog,renderer,agent,db,fixtures,evals,config}`, `tests/{e2e,repo}`, CI and the documents that describe them.

Sources were read in this order of authority (CLAUDE.md): the recorded decisions (CLAUDE.md files, ADRs 0001 to 0012), the tool-enforced rules (`.dependency-cruiser.cjs`, ESLint presets), the PRD and threat model, then the code. Existing audits were read as reasoning, not as proof, and each claim that matters here was re-checked against the code.

What was run:

| Check                                        | Result                                                                                                                                                                     |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check:boundaries`                      | Passed (apps, packages, tests).                                                                                                                                            |
| `pnpm test` (turbo)                          | 10 of 10 tasks successful, **replayed from the turbo cache** ("FULL TURBO"). The web task shows 84 tests in 10 files. It is not a fresh run.                               |
| Source greps                                 | `process.env` readers, `dangerouslySetInnerHTML`, `'use server'`, `PACKAGE_NAME` users, feature-to-feature imports, `lockSession` call sites, `idempotency`, `/me` in web. |
| Size count (non-test and test lines of code) | Section 2.                                                                                                                                                                 |

What was **not** run is listed in [section 9](#9-not-proven-locally).

## 2. The system as built

One Next.js app and one Fastify process share a single origin and one PostgreSQL database (a modular monolith, ADR 0001). The Fastify process also runs the agent loop in-process.

| Unit                      | Non-test / test lines | Responsibility, as the code shows it                                                                                                              |
| ------------------------- | --------------------: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`                |         5,273 / 6,323 | Fastify routes, services, repositories, Better Auth mount, config, run orchestration, SSE gateway, seed scripts.                                  |
| `apps/web`                |         1,749 / 1,743 | App Router shell; all data fetched in the browser with TanStack Query; the session stream state machine; sign-in, case list, case workspace.      |
| `packages/contracts`      |             810 / 360 | Zod schemas and inferred types: surface, patch, interaction, events, runs, sessions, ids, roles, money, errors, limits.                           |
| `packages/catalog`        |             923 / 712 | 16 component definitions, three validation layers, patch reducer, fallback builder, JSON Schema export and snapshots.                             |
| `packages/renderer`       |         2,071 / 1,549 | Surface store, registry, the 16 React components, `safeHref`, money formatting, and the session sequencer.                                        |
| `packages/agent`          |           1,259 / 923 | `AgentRunner` contract, four ports, toolbox (five read tools, two UI tools), prompts, SDK runner, fake runner, scripted model.                    |
| `packages/db`             |              830 / 63 | Drizzle schema (7 Better Auth and 13 product tables), 3 migrations, client factory, role bootstrap, `LISTEN`/`NOTIFY` helpers.                    |
| `packages/fixtures`       |             575 / 118 | Synthetic organizations, users, cases, policies and business data.                                                                                |
| `packages/evals`          |                7 / 23 | **Empty shell** (exports `PACKAGE_NAME`).                                                                                                         |
| `packages/config`         |                     – | ESLint, Prettier, TypeScript and Vitest presets.                                                                                                  |
| `tests/e2e`, `tests/repo` |    0 / 786, 0 / 1,886 | Playwright against `next start` plus a recording proxy and the real API; repository checks (boundaries, hooks, scripts, images, web conventions). |

### 2.1 Runtime composition

```text
Browser ──HTTP/SSE──► /api/* rewrite (dev) or reverse proxy (planned) ──► Fastify (one process)
   │                                                                          │
   └── /  ──► Next.js (RSC shell only; data fetched in the browser)           ├─ platform: config, logging, errors, http, auth (Better Auth)
                                                                              ├─ features: cases, sessions, runs, events, surfaces, datasets,
                                                                              │            policy, organizations, audit, snapshots
                                                                              ├─ runs.executor ──► @caselens/agent (AgentRunner) ──► model provider
                                                                              └─ pool (max 10) ──► PostgreSQL ◄── dedicated LISTEN connection
```

Wiring is explicit and manual. `main.ts` builds config, logger, database handle, auth and the runtime, then `buildApp` registers hooks and routes. `runtime.ts` creates every service and passes each one only the other services it names (`Pick<…>`). Nothing uses a DI container.

### 2.2 The three paths that matter

1. **Request path.** The `onRequest` origin check, then the `preHandler` that resolves the principal (Better Auth session lookup and a membership query), then route, then service, then repository. Authorization is in services; every repository function takes `organizationId`.
2. **Run path.** `POST /sessions/:id/messages` writes message, run, `run.started` event and audit row in one transaction (after locking the session row) and returns 202. An in-process `RunExecutor` then drives gathering, analyzing, composing and validating. Every executor write goes through `owned()`: one transaction that locks the session row and requires the run to be active at the executor's `attempt`.
3. **Stream path.** `appendEvent` reserves `seq` under the session row lock, inserts the event and calls `pg_notify` in the same transaction. One listener connection wakes the matching in-memory streams, which read `seq > cursor` in batches of 20. A keepalive tick every 15 s re-authorizes the viewer.

## 3. What is sound and should be kept

These were checked in code and are the reason the system is cheap to evolve. The target architecture keeps all of them.

| ID  | Strength                                                                                                                                                                                                                   | Evidence                                                                                                         |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| S1  | The dependency graph is acyclic, matches ADR 0002 and is machine-enforced (rules in `.dependency-cruiser.cjs`; the checker passes and is itself tested against generated fixtures).                                        | `.dependency-cruiser.cjs`, `tests/repo/src/boundaries.test.ts`.                                                  |
| S2  | Vendor isolation holds: only `packages/agent` reaches the AI SDK, only `packages/db` reaches Drizzle and `pg`, only `platform/auth` reaches Better Auth, and only `platform/config` reads the environment in product code. | Rules `ai-sdk-only-in-agent`, `drizzle-only-in-db`, `better-auth-only-in-platform-auth`; grep for `process.env`. |
| S3  | The agent cannot act. Its ports are four read/store interfaces bound to server context, tool inputs are strict Zod objects, and the phase tool table has no executing tool.                                                | `packages/agent/src/ports.ts`, `tools.ts`, `PHASE_TOOLS` in contracts.                                           |
| S4  | The event log design is correct for one database: `seq` is assigned under a row lock and committed with the event, so commit order equals `seq` order. The stream needs no buffer and no deduplication.                    | `sessions/service.ts` `reserveNextSeq`, `events/service.ts`, `events/stream.ts`.                                 |
| S5  | Executor fencing closes the "zombie executor" class. Writes check run ownership and attempt under the session lock.                                                                                                        | `runs/executor.ts` `owned()`, `runs/repository.ts` `isHeldBy`, `executor-fence.int.test.ts`.                     |
| S6  | Tenant isolation has two layers: repository discipline plus composite foreign keys `(organization_id, parent_id)`. The restricted application role cannot update or delete `audit_log`.                                    | `packages/db/src/product-schema.ts`, `admin.ts`, isolation suites.                                               |
| S7  | Model output is untrusted at three points: server validation (envelope, graph, props), client re-validation per node, and a closed registry keyed by `type@v`. Text renders only as React text children.                   | `catalog/validate.ts`, `renderer/surface-renderer.tsx`; no `dangerouslySetInnerHTML` in source.                  |
| S8  | Graceful shutdown is ordered (refuse, interrupt runs, drain streams) and bounded by a timeout.                                                                                                                             | `app.ts` `preClose`, `server.ts`.                                                                                |
| S9  | The recorded-decision discipline works: ADRs carry dated amendments, and the amendments describe measured behaviour (for example the 30 s rewrite timeout).                                                                | `docs/adr/`.                                                                                                     |

## 4. Findings

Severity is about the cost of leaving the finding alone as Phases 6 to 8 land: **High** (will cause rework or a defect class), **Medium** (friction or a latent risk), **Low** (hygiene). Each finding names the recommendation in the [target architecture](target-architecture.md) (T-) and the roadmap step (M-) that addresses it.

### F-01 (High): the session-lock rule is a convention, and its call sites are growing

CLAUDE.md and ADR 0011 require every transaction that writes session state to lock the session row first. ADR 0011 records why: the rule exists because 12 of 12 concurrent `startRun` trials deadlocked without it.

Nothing structural enforces it. `lockSession` is called by hand at seven sites outside `sessions` (`runs/service.ts:234`, `:297`, `:386`, `:471`; `runs/executor.ts:169`; `surfaces/service.ts:78`, `:107`) and implicitly by `reserveNextSeq`. Phase 6 adds at least three more writers (decide, execute, expire). The fence test suites prove today's sites; they cannot prove a new site.

Recommendation: T-01, M-1.

### F-02 (High): `runs` is the integration hub and Phase 6 will pull more into it

`runs/service.ts` (587 lines) and `runs/executor.ts` (615 lines) import eight other features (`audit`, `cases`, `datasets`, `events`, `organizations`, `policy`, `sessions`, `surfaces`). The executor holds the phase machine, budget accounting, tool-event persistence, the repair loop, ending selection and the heartbeat in one closure. This works and is well tested, but the file is the place where actions, approvals, interactions and tracing will all be added next.

The ending decision (`chooseEnding`) and the phase sequence are already pure enough to extract without changing behaviour.

Recommendation: T-02, M-2.

### F-03 (Medium): the reaper and shutdown are reachable from the routes' dependency

ADR 0007's amendment records the limit itself: `runsRoutes` receives the whole `RunsService`, so the types do not stop a route calling `reapStaleRuns`; a text-search test guards it instead (`reaper.test.ts`). The service object also exposes `shutdown`, `startReaper` and `activeRunCount` to the routes.

Recommendation: T-02 (split the interface so the compiler enforces it), M-2.

### F-04 (Medium): services depend on the HTTP layer, which depends on Better Auth

Five service files (`audit`, `cases`, `datasets`, `events`, `runs`) import `parseInput` or the cursor helpers from `platform/http`. That module's index also imports `principalOf` from `platform/auth` (`platform/http/index.ts:4`), so loading any of those services loads Better Auth at runtime. The rule `better-auth-only-in-platform-auth` checks direct imports only and does not see this.

Consequence: service unit tests carry the auth dependency, and the "platform/auth is the only place that knows Better Auth" intent is weaker than the rule suggests. Services also throw `AppError`, which carries an HTTP status; that coupling is acceptable at this size and is not recommended for change.

Recommendation: T-03, M-1.

### F-05 (High, Phase 6 blocker): idempotency exists for messages only

PRD 5.4 and 8.3 require idempotency keys on mutating commands. In the code only `POST /sessions/:id/messages` is idempotent (unique `(session_id, client_msg_id)`). The web `apiSend` accepts an `idempotencyKey` and sets an `idempotency-key` header, but the API contains no reference to idempotency (grep over `apps/api/src`), so the header is ignored. Cancel and retry are idempotent only through state checks that answer `409` on repeat.

For actions the PRD also requires a unique `(session_id, idempotency_key)` constraint and "execute once". That needs a design before code (T-04).

Recommendation: T-04, M-4.

### F-06 (High, Phase 6): the approval and execution path has no designed shape yet

Nothing exists for `actions`, `approvals`, `POST /sessions/:id/actions`, `POST /sessions/:id/interactions`, `GET /sessions/:id/log`, `GET /approvals`, `POST /approvals/:id/decision`, `action.result` or `approval.updated`. `describeAction` is stubbed to `null` in the web host, so every `ApprovalCard` is disabled by design. The PRD fixes the rules (server decides against the stored surface, role and limits; arguments cannot be edited at the click; execute once; audit every transition), but not where the transaction boundary sits when an executor calls an external system.

Recommendation: T-04, M-4. The new contract members need Gate A approval (T-09).

### F-07 (Medium): database pool is fixed at 10 and is not configurable

`createDatabase` accepts `maxConnections` (default 10), but `main.ts:26` passes only `onPoolError`, and `platform/config` has no pool variable. The same pool serves requests, executor transactions (several per tool call), snapshot reads and, per open stream, the access recheck every 15 s (principal plus visibility, several queries). Better Auth runs a session lookup plus a membership query on every authenticated request. At four streams per user, a few concurrent users can queue behind 10 connections.

This is a latent capacity risk, not a measured failure. No load measurement exists.

Recommendation: T-07, M-3 (configurable pool and a measurement), then decide on any principal caching.

### F-08 (Medium): the first workspace load is a serial waterfall

`CaseWorkspace` fires `GET /cases/:id` and `POST /cases/:id/session` in parallel, and only then `GET /sessions/:id/snapshot` (its query is disabled until the session id is known), and only then, if a run is active, the stream. That is two sequential round trips before the surface can render, all after the JavaScript has loaded, because lists and detail are fetched in the browser (ADR 0009).

The cause is API shape, not the frontend stack. PRD 9.6 targets are "to calibrate in Phase 7", so no budget is violated today.

Recommendation: T-06, M-5 (measure first; an additive endpoint or an additive response field is the likely fix).

### F-09 (Medium): production packaging does not exist and has two latent traps

There is no Dockerfile, no reverse-proxy configuration and no deploy workflow (`git ls-files` shows only `docker-compose.yml`, for PostgreSQL). ADR 0006 says the production proxy is "not yet verified". Two concrete problems for Phase 8:

1. `tsup` bundles only `src/main.ts`. `db:migrate`, `db:seed` and `db:reset` run through `tsx`, which is a **dev dependency**. A production image has no way to run migrations as a release step without a built migration entry.
2. `MIGRATIONS_FOLDER` is `new URL('../migrations', import.meta.url)` relative to `packages/db/src`. It resolves correctly from source and would resolve to a non-existent folder if `admin.ts` were bundled into `dist/`.

Recommendation: T-08, M-7.

### F-10 (Medium): the Gate A "eval case" rule has no mechanism

ADR 0008 says adding a catalog component or prop "requires an eval case that fails without it" and "the catalog stays at 16 until such a case exists". `packages/evals` is an empty shell, so the condition cannot be met today. The catalog is therefore frozen in practice, which is safe, but the rule is unenforceable and the ADR's escape route is closed. Also, a real model's first-attempt validity, latency and cost are unmeasured (`agent:smoke` has not been run, per ADR 0010 and the threat model).

Recommendation: T-10, M-6.

### F-11 (Medium): single-process assumptions are scattered, not named

ADR 0011 states the API is one process. The assumption lives in four places: the executor map in `runs/service.ts`, the per-user stream cap in `events/gateway.ts`, the in-process `drainTimeout` and shutdown, and the reaper timer. It is a sound MVP choice; the risk is that an ordinary platform setting ("run two instances") silently changes behaviour: the stream cap becomes per instance, a deploy interrupts only its own runs, and a cancel for another instance's run waits for that executor's next guarded write or heartbeat.

Cross-instance correctness of the reaper and cancel was reasoned from code, not tested with two processes.

Recommendation: T-07 (name the topology and its limits), M-7.

### F-12 (Medium): the web HTTP client carries a large neutralisation layer

ADR 0009's amendment (owner decision) put Axios 1.21.1 in the web app. The transport then disables Axios's own behaviour: `adapter: 'fetch'`, `responseType: 'text'`, empty `transformRequest` and `transformResponse`, `validateStatus: () => true`, `withXSRFToken: false`, no timeout, no interceptors, header suppression, and error translation back to `fetch` shapes (`apps/web/src/shared/api-client/index.ts`). The ADR records +20.6 KB gzip on routes that call the client and a test shim for relative URLs.

This is a recorded owner decision, so it is **not** recommended for change here. The documented cost and the amount of code that restores `fetch` behaviour are the evidence for the owner to weigh in a later review (D-P03 in the decision register).

### F-13 (Low): leftover Phase 1 wiring

`apps/api/src/main.ts:1-18` imports `PACKAGE_NAME` from five packages only to log them (`LINKED_PACKAGES`), and `apps/web/src/app/page.tsx` does the same for two. These were smoke checks for package linking in Phase 1. They add runtime imports with no behaviour. Removing them touches only those two files plus the tests that assert the markers; the `PACKAGE_NAME` exports themselves are part of the Gate A surface and stay.

Recommendation: M-1 (optional).

### F-14 (Low): hand-written duplicates of contract types in the API

ADR 0002 rule 4 says shared types are inferred from Zod and duplicate hand-written interfaces are rejected in review. `RunSummary` (`runs/service.ts:41`) and `Session` (`sessions/service.ts:8`) are hand-written interfaces that overlap contracts' `Run` and `Session`. They carry extra server-only fields (model, budgets, cost), so they are not strict duplicates, but they will drift unless derived (`z.infer` of a server schema or `Pick`/`Omit` of one).

Recommendation: T-02 (as part of the run split), M-2.

### F-15 (Low): contracts holds agent policy

`PHASE_TOOLS`, `READ_TOOLS` and `UI_TOOLS` in `packages/contracts/src/runs.ts` are behaviour tables, not schemas, in a package described as "Zod schemas and types". They are consumed by both the API and the agent, which is why they sit there. They are covered by Gate A, so moving them is not proposed. They are noted so that no further policy tables are added there; new ones belong with the code that enforces them.

### F-16 (Low): documentation drift

Verified drift is listed in [section 6](#6-existing-documentation-checked-against-the-code). The most consequential is that `docs/frontend-stack-audit.md` still reads "Stage A proposal. Nothing has been applied" and recommends choices the owner later reversed.

Recommendation: M-0.

## 5. Conformance to the PRD

### 5.1 REST surface (PRD 8.3)

| PRD route                                                        | State                                                                                                      |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET /me`                                                        | Built. **No consumer in the web app** (only the api-client tests call `/me`).                              |
| `GET /cases`, `GET /cases/:caseId`                               | Built.                                                                                                     |
| `POST /cases/:caseId/session`                                    | Built.                                                                                                     |
| `GET /sessions/:id/snapshot`, `/events`                          | Built.                                                                                                     |
| `POST /sessions/:id/messages`                                    | Built, idempotent via `clientMsgId`.                                                                       |
| `POST /runs/:id/cancel`, `/retry`                                | Built. Retry is limited to `interrupted` runs (PRD also names failed runs; ADR 0011 records the decision). |
| `GET /sessions/:id/datasets/:dsId`                               | Built.                                                                                                     |
| `GET /policies`, `GET /policies/:versionId`                      | Built.                                                                                                     |
| `GET /healthz`, `/readyz`                                        | Built.                                                                                                     |
| `POST /sessions/:id/interactions`                                | Not built (moved to Phase 6, ADR 0011).                                                                    |
| `POST /sessions/:id/actions`                                     | Not built.                                                                                                 |
| `GET /approvals`, `POST /approvals/:id/decision`                 | Not built.                                                                                                 |
| `GET /sessions/:id/log`                                          | Not built (moved to Phase 6, ADR 0011).                                                                    |
| `GET /audit`, `GET /usage`, `GET /members`, `PATCH /members/:id` | Not built.                                                                                                 |

### 5.2 Deliberate deviations already on record

| Topic                    | PRD says                                  | Code and decision                                                           |
| ------------------------ | ----------------------------------------- | --------------------------------------------------------------------------- |
| List and shell rendering | Server components for the shell and lists | Server Components for layout only; lists fetched in the browser (ADR 0009). |
| Auth mount path          | `/api/auth/*` in the brief                | `/api/v1/auth/*` (ADR 0007).                                                |
| Retry scope              | interrupted or failed                     | interrupted only (ADR 0011).                                                |
| Demo business data       | A separate demo schema                    | In-memory fixtures behind `CaseDataPort` (ADR 0010).                        |
| Browser SSE probe        | `/me` probe (audit)                       | Snapshot read decides (ADR 0012).                                           |

### 5.3 Security items still open (PRD 9, threat model)

CSRF token, Content-Security-Policy, rate limits (sign-in, stream opens, run starts), daily run caps, spend ceiling, kill switch and OpenTelemetry are Phase 7. The `Origin` check accepts a request with no `Origin` header (ADR 0011). A revoked viewer can keep receiving events for up to one keepalive interval (15 s). These are known and recorded; none is new.

## 6. Existing documentation checked against the code

### 6.1 `docs/frontend-stack-audit.md` (2026-12-01)

Header states "Stage A proposal. Nothing in this document has been applied." ADR 0009 accepted it with amendments, and most of it is now implemented. Claims that the code or later ADRs contradict:

| Audit statement                                        | Current state (verified)                                              | Authority                      |
| ------------------------------------------------------ | --------------------------------------------------------------------- | ------------------------------ |
| Native `fetch` is the HTTP client (D.6)                | Axios 1.21.1 with the `fetch` adapter (`shared/api-client/index.ts`). | ADR 0009 amendment 2026-12-01. |
| Adopt `msw` and test with it (B, C, D.9)               | Not added; tests stub `fetch` and `EventSource`.                      | ADR 0009 amendment 2026-12-02. |
| `/me` probe tells expiry from outage (D.8)             | The snapshot read decides; `/me` is unused by the web app.            | ADR 0012.                      |
| `useMe()` owns principal and nav (D.4, D.7)            | Not built; no role-based navigation yet.                              | ADR 0009 amendment.            |
| Reject Husky, lint-staged, commitlint (summary table)  | Adopted.                                                              | ADR 0009 amendment 2026-12-02. |
| `apps/web` has no `user-event` (A.1)                   | `@testing-library/user-event` 14.6.13 is a web dev dependency.        | ADR 0009 amendment.            |
| 20 external frontend packages (summary)                | Axios makes 21 at the web boundary.                                   | `apps/web/package.json`.       |
| Phase 5 "next" items (SSE hookup, query-key factories) | Built.                                                                | ADR 0012.                      |

Claims that **still hold**: one Radix copy (`radix-ui` 1.8.1 in web and renderer), `zod` not a direct web dependency, the release-age hazard, the 32.5 KB gzip Zod chunk reasoning, TypeScript held at 6.0.3, no route handlers or Server Actions (checked by `web-no-route-handlers`).

Verdict: keep the file as a dated record but mark it superseded by ADR 0009 and its amendments, so nobody reads its recommendations as current (roadmap M-0). Do not rewrite it in place.

### 6.2 Other drift

| Document                     | Drift                                                                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/runbook.md:1`          | Title says "local development, Phase 4"; Phase 5 (routes, stream, web pages) is built.                                                                                                         |
| `apps/api/README.md`         | Scripts line lists `db:migrate`, `db:seed`, `db:reset`, `agent:run-fake`; `agent:smoke` and `agent-case.ts` also exist in `src/scripts`.                                                       |
| ADR 0007, _Query API_        | Lists `and`, `eq`, `gt`, `asc`, `desc`, `sql` as the exported operators; `packages/db/src/index.ts` also exports `inArray`, `isNotNull`, `lt`. Additive and harmless; the ADR's list is stale. |
| `packages/evals/README.md`   | Plans "Phase 6"; the PRD places the eval runner in Phase 7.                                                                                                                                    |
| ADR 0008, _Additive exports_ | States only `catalog` has snapshots; still true. ADR 0011 adds the `renderer` and `contracts` exports it approved; they are present in the indexes.                                            |
| `docs/threat-model.md`       | Self-described "INCOMPLETE" outline; Phase 7 review pending. Consistent with the code for Phases 2 to 5.                                                                                       |

## 7. Risks for the remaining phases

| Risk                                                                                                     | Phase | Linked finding | Likelihood and effect                                                                        |
| -------------------------------------------------------------------------------------------------------- | ----- | -------------- | -------------------------------------------------------------------------------------------- |
| A new writer misses the lock-first rule and deadlocks or reorders events under load.                     | 6     | F-01           | Likely without a structural fix; the original deadlock reproduced 12 of 12.                  |
| External execution is performed inside a database transaction, or outside one without a recovery path.   | 6     | F-06           | Real connectors are out of scope, but the mock executor will set the pattern.                |
| Approval arguments are trusted from the request instead of the stored surface.                           | 6     | F-06           | PRD forbids it; the stored surface must be the source. Needs a test per PRD acceptance list. |
| `ErrorCode` and `ServerEvent` additions break exhaustive handling in the sequencer or the web client.    | 6     | F-06           | ADR 0008's review step exists for this; it needs to be run, not skipped.                     |
| Pool exhaustion under concurrent users and streams.                                                      | 6, 8  | F-07           | Unmeasured.                                                                                  |
| The real model's first-attempt validity, latency and cost fall short of PRD 9.6 and nothing measures it. | 7     | F-10           | Unmeasured; `agent:smoke` has not run.                                                       |
| Packaging is first attempted at the end and the migration and proxy traps (F-09) surface late.           | 8     | F-09           | High, because it is the last phase and ADR 0006 is unverified in production.                 |
| Scaling to two instances changes semantics silently.                                                     | 8+    | F-11           | Moderate.                                                                                    |

## 8. Summary

The architecture is coherent and well enforced for what exists. No finding requires reworking the dependency graph, the package set, the database design or the event log. The work that matters is smaller and sharper:

1. Make the session-lock rule structural before Phase 6 adds writers (F-01).
2. Split `runs` along a seam that already exists, and narrow the reaper's reachable interface (F-02, F-03).
3. Design the action and approval path as a bounded, idempotent state machine before writing it (F-05, F-06).
4. Measure the things the system has never measured: pool pressure, first-load latency, a live model (F-07, F-08, F-10).
5. Start packaging early enough that Phase 8 contains no surprises (F-09).

## 9. Not proven locally

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm build`, `pnpm test:integration` and `pnpm test:e2e` were not run. The integration and e2e suites need PostgreSQL, which was not started.
- `pnpm test` was **replayed from the turbo cache**; it was not forced.
- No load, latency or pool measurement exists, so F-07 and F-08 are reasoned from code.
- Two-process behaviour (F-11) is reasoned from code, not tested.
- The bundled-migrations trap (F-09, point 2) is reasoned from `MIGRATIONS_FOLDER` and the `tsup` entry list; a bundle containing `admin.ts` was not built.
- The PRD was read as text extracted from the PDF; figures and diagrams may have lost layout.
- Live-model behaviour, CSP behaviour under Next.js and OpenTelemetry integration with `ai` 7.0.183 were not investigated against the installed packages.
