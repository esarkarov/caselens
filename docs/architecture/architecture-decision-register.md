# CaseLens architecture decision register

- Date: 2026-12-03. Status: **Reviewed by the owner on 2026-12-03.** [Owner decisions](#owner-decisions-2026-12-03) override any recommendation below. No implementation step is authorized by this register.
- Evidence: [architecture assessment](architecture-assessment.md). Target: [target architecture](target-architecture.md). Steps: [migration roadmap](architecture-migration-roadmap.md).
- How to answer: "accept all recommended, except D-xx (…)". An accepted decision that changes a recorded rule is recorded through the `record-decision` skill as a new ADR or a dated amendment, with its enforcing rule and test in the same change. A decision that keeps a recorded rule needs no record. Accepted ADR text is never rewritten.
- This version includes the challenge by the `software-architect` and `security-engineer` agents; [section E](#e-what-the-review-changed) lists what each changed.
- **Superseded in part on 2026-12-28:** [ADR 0015](../adr/0015-frontend-layers.md) adds `entities/` to the web app and `domain/`, `application/` and `infrastructure/` to two of its features. That replaces the rejection of these folders in D-01.
- **D-01 is superseded for the web app on 2026-12-28** by [ADR 0016](../adr/0016-web-responsibility-folders.md): web features and entities use responsibility folders ([standard](frontend/folder-and-coding-standard.md)), and the inner layers of ADR 0015 end. For the API, D-01 stays valid.

## Owner decisions (2026-12-03)

Every recommended answer is accepted, with these changes. They are recorded in [ADR 0013](../adr/0013-actions-and-approvals.md) and one amendment each to ADR 0003, 0005, 0007, 0008, 0009 and 0011.

| ID   | Owner decision                                                                                                                                            | Checked before recording                                                                                                                                                                                                                                                                               |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D-14 | Accepted. Check PRD 8.3 for header or body before fixing a body field                                                                                     | PRD 8.3 lists `idempotencyKey` among the request fields, beside `clientMsgId` and `clientEventId`, and no header: **body field**                                                                                                                                                                       |
| D-15 | Two transactions, the `executing` status and the attempt column accepted. Recovery sweep **deferred** until a non-mock executor exists. Expiry sweep kept | —                                                                                                                                                                                                                                                                                                      |
| D-16 | Confirmed as in ADR 0007, unless PRD 3.5 contradicts it                                                                                                   | No contradiction: 3.5 says "Yes" to "View and work assigned cases" for tier 1, tier 2 and manager, and "No case actions" for admin. It neither grants nor forbids "all cases". PRD 8.3 words the `GET /cases` roles "any member except admin-only views", which reads differently from the admin `403` |
| D-17 | No self-approval                                                                                                                                          | —                                                                                                                                                                                                                                                                                                      |
| D-23 | Limits come from the policy active at decision time; the request-time snapshot goes in the audit row                                                      | A conflict with PRD 8.3 and 9.2 on the request fields was found afterwards; the owner then decided it (D-23)                                                                                                                                                                                           |
| D-25 | Reject mutating `/api` requests without `Origin` before actions ship; keep the CSRF token for Phase 7. Verify the cookie `SameSite` setting first         | Installed Better Auth gives the session cookie `SameSite=Lax` and `HttpOnly` on HTTP and HTTPS bases (read from its context in `node`); the repository sets no cookie override. The integration test asserting it was not run                                                                          |
| D-07 | Added to the runs step: a run that fails to be reaped is logged and skipped                                                                               | —                                                                                                                                                                                                                                                                                                      |

## A. Summary

Touches: **Sec** security, **Ten** tenant isolation, **API** API compatibility, **Exp** package exports (Gate A), **Sch** database schema, **Run** runtime behaviour. "—" touches none of them.

| ID   | Decision                                                                                                                                        | Recommended answer                     | Blocking                         | Touches            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | -------------------------------- | ------------------ |
| D-01 | Keep "a feature holds what it needs"; reject the task's template folders; no numeric folder thresholds. **Web part superseded by ADR 0016**     | Accept                                 | No                               | —                  |
| D-02 | Contracts schemas are the DTOs; no backend `dto/`, `mappers/`, `controllers/`; JSON-typed fields are projected explicitly                       | Accept                                 | No                               | Sec                |
| D-03 | Keep each route's explicit `.parse`; add a response test over every registered route and success status; defer a serializer compiler            | Accept                                 | No (do before Phase 6 routes)    | Sec (tests)        |
| D-04 | `sessions.inLockedTransaction` opens every session-writing transaction and locks first; a text test allows no other `.transaction(` in features | Accept                                 | No (do before Phase 6 writers)   | Run                |
| D-05 | Move `meRoutes` to `platform/auth/http.ts`; services validate internal input with `Schema.parse` (a `500`, not a `400`)                         | Accept, alongside Phase 6              | No                               | Run                |
| D-06 | Add boundary rules: platform never imports features; cross-slice imports type-only; non-route feature code never loads `platform/auth`          | Accept                                 | No                               | —                  |
| D-07 | Routes and `app.ts` receive only the run commands they call; the sweep takes an explicit scope (`reapAll`, `reapInOrganization`)                | Accept, alongside Phase 6              | No                               | Sec, Ten           |
| D-08 | Phase 6 slice placement (actions with approvals; interactions in runs; log in events; members in organizations through `AuthPort`)              | Accept                                 | Yes, for Phase 6 backend start   | Sec                |
| D-09 | Web: `shared/ui` with `RequestProblem` and a button; `features/policies`                                                                        | Accept, alongside Phase 6              | No                               | —                  |
| D-10 | Keep the four-folder depth limit and its current check scope                                                                                    | Accept                                 | No                               | —                  |
| D-11 | Keep the name and scope of `platform/`                                                                                                          | Accept                                 | No                               | —                  |
| D-12 | Correct stale documents (slice READMEs, API README, ADR 0007 operator list)                                                                     | Accept                                 | No                               | —                  |
| D-13 | `platform/db`: keep the README-only folder and correct its text                                                                                 | Accept                                 | No                               | —                  |
| D-14 | Idempotency for Phase 6 commands: a body field, a unique key per organization and session, bound to actor and request                           | Accept                                 | **Yes**, for actions             | API, Exp, Sch, Run |
| D-15 | Two-phase action execution with an `executing` status, an attempt fence and recorded sweeps                                                     | Accept                                 | **Yes**, for actions             | Sec, Ten, Sch, Run |
| D-16 | Confirm or correct case visibility by role (ADR 0007 assumption)                                                                                | Owner confirms                         | **Yes**, for approvals and audit | Sec, Ten           |
| D-17 | May a requester approve their own above-limit action?                                                                                           | No, until the PRD owner says otherwise | **Yes**, for approvals           | Sec                |
| D-18 | Approval queue freshness: poll with TanStack Query; no organization-level stream                                                                | Accept                                 | No                               | Run                |
| D-19 | Add export snapshot tests for `contracts` and `renderer`                                                                                        | Accept, with the Phase 6 Gate A review | No                               | Exp (tests only)   |
| D-20 | Derive `Session` and `RunSummary` from contracts and row types                                                                                  | Accept, alongside                      | No                               | —                  |
| D-21 | Remove the Phase 1 `PACKAGE_NAME` wiring imports from `main.ts` and `app/page.tsx`                                                              | Accept, when those files change        | No                               | —                  |
| D-22 | Accept the "leave as is" list                                                                                                                   | Accept                                 | No                               | —                  |
| D-23 | Action requests are server-bound: targets, arguments and effect summaries come from server data, never from the request or the model            | Accept                                 | **Yes**, for actions             | Sec, Ten, API      |
| D-24 | Inventory the Better Auth mount and allow only the endpoints the product uses                                                                   | Accept, before Phase 6 members         | No                               | Sec                |
| D-25 | CSRF for the first routes with external effects: accept the Phase 7 deferral explicitly, or move it before actions                              | Owner decides                          | **Yes**, for actions             | Sec                |
| D-26 | Datasets answers a hidden session with the same `404` message as a missing one                                                                  | Accept, alongside                      | No                               | Sec                |

Blocking decisions were all Phase 6 product and security questions (D-08, D-14 to D-17, D-23, D-25). They are all decided. No structural decision blocks Phase 6.

## B. Decisions in detail

### D-01 Feature contents

**Superseded for the web app by [ADR 0016](../adr/0016-web-responsibility-folders.md) (2026-12-28).** The text below is the record of 2026-12-03 and holds for the API only.

- **Current:** ADR 0001 amendment (2026-12-03): a feature holds what it needs; `utils`, `helpers`, `types`, `services` are not module names. ADR 0009 amendment: split `queries.ts` "when it serves several resources and is hard to read". Root `CLAUDE.md`: no generic `utils`, `helpers`, `constants`, `services`, `hooks` or `types` folders.
- **Proposed:** keep all three as written. Reject the task's feature folders (`api/`, `hooks/`, `model/`, `services/`, `types/`, `utils/`, `validation/`, `constants/`, `config/`, `lib/`, `mappers/`) and backend folders (`controllers/`, `dto/`, `mappers/`, `models/`, `repositories/`, `routes/`, `schemas/`, `services/`, `types/`, `utils/`), and `widgets/` and `entities/`. The one optional grouping is `components/<group>/`, by the reader's judgment, as the ADR 0001 amendment allows. No numbers.
- **Motivation:** the counts in [assessment, section 6](architecture-assessment.md#6-the-tasks-proposed-directories-measured-against-the-code): most proposed folders would hold zero or one file.
- **Alternatives:** adopt the template (rejected: empty folders, forbidden names); numeric thresholds (rejected after review: `hooks/` conflicts with `CLAUDE.md`, `domain/` is the layer the ADR 0001 amendment rules out, current code already exceeds the numbers, and recording numbers is the rigidity the owner objects to).
- **Advantages:** no churn, no new rule. **Disadvantages:** "hard to read" stays a judgment. **Risks:** low.
- **Affected:** none. **Related ADRs:** 0001, 0009. **Migration:** none; the decision keeps recorded rules. **Blocking:** no.

### D-02 Contracts are the DTOs

- **Current:** routes parse responses with contracts schemas; services map rows with one function per entity (`toCase`, `toSession`, `toRunSummary`, `toSummary`, `toServerEvent`). `z.object` strips undeclared keys at every declared object level. It does not strip inside `z.record` fields: `JsonObject` (`packages/contracts/src/datasets.ts:20`) carries dataset rows and audit `details`, and audit details hold `model` and token counts (`runs/service.ts:333`, `runs/executor.ts:514-521`).
- **Proposed:** record this as the DTO design: request and response DTOs are contracts schemas; persistence models are Drizzle row types owned by repositories; mapping happens in the service; server-only shapes derive from the two (D-20). No backend DTO or mapper layer. A JSON-typed response field (dataset rows, surface props and state, audit details) gets an explicit projection or a per-type schema in the service that fills it; the parse does not protect it.
- **Motivation:** a second DTO copy would drift from the one Gate A protects. PRD 5.4 already says requests and responses validate against contracts. Phase 6 adds `GET /audit`, whose `details` would otherwise expose the fields the parse protects elsewhere.
- **Alternatives:** backend `dto/` with `toDto` mappers (rejected: duplicates contracts); return rows directly (rejected: leaks persistence fields and `Date` objects).
- **Advantages:** one shape per wire concept. **Disadvantages:** a server-only response field would need a contracts change (Gate A). **Risks:** a JSON field filled by spreading a source object; the projection rule closes it.
- **Affected:** `apps/api/CLAUDE.md` ("Data and requests"). **Related ADRs:** 0002 (rule 4), 0008. **Migration:** two sentences in `apps/api/CLAUDE.md`. **Blocking:** no.

### D-03 Response shaping: explicit parse plus a route-wide test

- **Current:** each route calls `Schema.parse(result)`; `snapshots/service.ts:31` parses in its service. Fastify serializes whatever the handler returns. Nothing makes a new route parse. The one leak guard is nested (`run-routes.int.test.ts:101`).
- **Proposed:** keep the explicit `.parse`. Add an integration test that collects the registered routes with an `onRoute` hook on `buildApp`, fails when a route under `/api/v1` (other than the auth mount and the SSE route) has no case, and for each case and each success status the route can send asserts `expect(body).toEqual(Schema.parse(body))`. Parsing strips extra keys at every depth, so an undeclared key anywhere fails.
- **Motivation:** P-01. Phase 6 adds about ten routes. A key-set check on the top level would miss the real leak, which sits one level down (`RunSummary` inside `run`).
- **Alternatives:** (a) leave as is (cost: one forgotten `parse` leaks `organizationId`, `budgets`, cost); (b) a Zod serializer compiler with a startup check, deferred. If ever adopted it must: require a schema for every `2xx` status the route sends or a `2xx` key, because Fastify serializes an undeclared status with `JSON.stringify` (`fastify/lib/reply.js:1086-1092`, read, not run); apply Zod only to `2xx`, because an error envelope failing a Zod schema reaches Fastify's fallback handler and sends the Zod message; log only the route, status and issue `code` and `path`; exempt SSE by a route flag, not by URL; and state that string payloads, `reply.hijack()` and `reply.raw` bypass it. (c) `@fastify/type-provider-zod` (a dependency; no need shown).
- **Advantages:** correctness is pinned, not only presence; no runtime path changes; no ADR. **Disadvantages:** the test needs a database (integration suite). **Risks:** a route whose fixture cannot reach a success status; the test then fails until a case exists, which is the intent.
- **Affected:** a new `apps/api/src/testing/response-shapes.int.test.ts`. **Related ADRs:** 0007, 0008. **Migration:** M-1. **Blocking:** no; do before the first Phase 6 route.

### D-04 Lock-first transactions

- **Current:** writers call `sessions.lockSession(tx, …)` by hand at 7 sites, plus `reserveNextSeq`; `surfaces/service.ts:63-64` opens its own transaction when none is passed. ADR 0011 records that skipping it deadlocked 12 of 12 trials, through the key-share lock an FK insert takes. `events`, `datasets`, `audit_log`, `runs`, `messages` and `surfaces` all have FKs to `sessions` (`packages/db/src/product-schema.ts`), so `audit.append` and `datasets.createDataset` are lock-order writers too.
- **Proposed:** `sessions.inLockedTransaction(organizationId, sessionId, work)` opens the transaction, takes the lock, then runs `work(tx)`. It replaces the 7 hand-written sites and the no-transaction branch in surfaces; `owned()` in the executor wraps it and keeps its fence. A text test in the style of `reaper.test.ts:104-112` allows `.transaction(` in `features/**` only in `sessions/service.ts`, the read-only `snapshots/service.ts` and the nested savepoint in `datasets/repository.ts`. Writer signatures stay as they are. No `lastSeq` in any token: each append re-reads under the lock today, which is correct.
- **Motivation:** P-02. Phase 6 adds writers for action requests, results, approval decisions and expiry; with the helper, Tx A and Tx B are lock-first by construction.
- **Alternatives:** leave as is; a `LockedSession` token taken by every writer (the first draft; rejected after review: the guarantee holds only if every FK-bearing writer takes it, signatures change across six slices, a `lastSeq` field goes stale across consecutive appends, and nine test call sites pass a bare transaction).
- **Advantages:** one entry point; a new transaction outside it fails a test. **Disadvantages:** a text test, not a type. **Risks:** a missed site; the existing lock and fence suites must pass unchanged.
- **Affected:** `features/{sessions,surfaces,runs}`, new `features/sessions/lock.test.ts`. **Related ADRs:** 0007, 0011. **Migration:** M-2, before the first Phase 6 writer; dated amendment to ADR 0011. **Blocking:** no.

### D-05 Services stop loading Better Auth; internal input failures

- **Current:** `platform/http/index.ts` imports `platform/auth` only for `meRoutes` (`:4`, `:62-70`) and re-exports `parseInput` and cursors. Five services import `platform/http`. Four validate their own internal input with `parseInput(…, 'body')` (`audit/service.ts:26`, `datasets/service.ts:42`, `events/service.ts:57`, `runs/service.ts:274`), so a programming error answers `400 validation_failed` with Zod issues echoed.
- **Proposed:** move `meRoutes` into `platform/auth/http.ts`, next to `authRoutes` and `principalOf`. The four services validate internal input with `Schema.parse`, which surfaces as a generic `500`. `parseInput` and the cursors stay in `platform/http`; `decodeCursor` keeps answering `400` for a client cursor.
- **Motivation:** P-03; services stop loading Better Auth; client and server errors stay distinct.
- **Alternatives:** a new `platform/validation` folder (the first draft; rejected after review: `parseInput` is request parsing and only routes would use it, so `http` is its right home).
- **Advantages:** no new folder, no route edits. **Disadvantages:** none material. **Risks:** a `500` logs the ZodError with `{ err }` (`platform/errors/index.ts:61`); Zod 4 omits the input by default (not verified for the installed version). Log only issue `code` and `path` if that changes.
- **Affected:** `platform/{http,auth}`, `app.ts`, 4 services. **Related ADRs:** 0005. **Migration:** M-3, alongside. **Blocking:** no.

### D-06 New boundary rules

- **Current:** true today and unchecked: `platform` imports no feature; all 27 cross-slice imports are `import type` (`apps/api/CLAUDE.md` calls this "Convention, not enforced").
- **Proposed:** add `api-platform-no-features` and `api-feature-type-only` (`dependencyTypesNot: ['type-only']` on cross-slice edges) now. After D-05, add `api-feature-no-auth-runtime`: files under `features/` other than `routes.ts` and `<x>-routes.ts` may not import `platform/auth` except as a type. Each rule gets a fixture violation in `tests/repo/src/boundaries.test.ts`, including an inline `import { type X }`, whose classification under `verbatimModuleSyntax` is not verified. Update `apps/api/CLAUDE.md` in the same commit.
- **Not proposed:** extending the depth and naming check to every `src/` (the first draft). It fails at once on `packages/catalog/src/__snapshots__/`, `packages/config` has no `src/`, and the API's deepest path is two folders.
- **Motivation:** P-08; cheap while the code complies. **Alternatives:** leave as conventions.
- **Advantages:** two conventions become mechanical. **Disadvantages:** more rules to read. **Risks:** a false positive on test files; scope rules to non-test source.
- **Affected:** `.dependency-cruiser.cjs`, `tests/repo/src/boundaries.test.ts`, `tests/repo/src/fixture-repo.ts`, `apps/api/CLAUDE.md`. **Related ADRs:** 0002, 0003. **Migration:** M-1 (first two), M-3 (third); dated amendment to ADR 0003. **Blocking:** no.

### D-07 Narrow the run commands and scope the sweep

- **Current:** `runsRoutes` receives the whole `RunsService` (`app.ts:126`), which exposes `reapStaleRuns`, `startReaper`, `shutdown`, `activeRunCount` (`runs/service.ts:509-583`). `reapStaleRuns(scope: { organizationId?: string } = {})` (`runs/service.ts:227`) sweeps every organization when the field is missing. ADR 0007's amendment names the limit; `reaper.test.ts:104-112` checks the call sites as text.
- **Proposed:** `RunsRoutesOptions.runs` becomes `Pick<RunsService, 'startRun' | 'cancelRun' | 'retryRun'>` (plus `startInteraction` in Phase 6); `app.ts` receives `Pick<RunsService, 'shutdown'>`. Replace the optional scope with `reapAll()` (called by the reaper timer only) and `reapInOrganization(organizationId: string)`; keep `reaper.test.ts` and update its allowlist to the new names.
- **Motivation:** P-04; Phase 6 adds `POST /sessions/:id/interactions` to `runs`, so the file changes anyway. A forgotten field must not mean "every tenant".
- **Alternatives:** a separate `runs/maintenance.ts` (the first draft). The reviewers disagreed: security preferred it as a runtime separation; the architect found it moves shared closure state (`active`, `admissions`, `closing`; `runs/service.ts:112-175`) across two modules while the text test already checks runtime reach. Recommended: no split.
- **Advantages:** routes cannot name the sweep by type; the cross-tenant call is explicit. **Disadvantages:** `Pick` narrows the type, not the object. **Risks:** shutdown ordering in `app.ts` `preClose`; `server.test.ts` and `app.test.ts` cover it.
- **Owner addition (2026-12-03):** each run in a sweep gets its own error handling; a failing run is logged and skipped, so it cannot delay recovery for the runs after it.
- **Affected:** `features/runs/{service,routes,repository,reaper.test}.ts`, `app.ts`. **Related ADRs:** 0007 amendment, 0011. **Migration:** M-4, alongside the interactions route; dated amendment to ADR 0007. **Blocking:** no.

### D-08 Phase 6 slice placement

- **Current:** README-only `actions` and `usage` slices; nothing for approvals, interactions, log, audit routes or members. `member` is a Better Auth table read on every request (`platform/auth/better-auth.ts:93-100`).
- **Proposed:** [target, section 4.4](target-architecture.md#44-phase-6-placement): `actions` owns actions, approvals, the registry, `decideAction`, the executor port and the mock executor; agent interactions in `runs`; the log in `events`; audit routes in `audit`; usage in `usage`; members in `organizations`, writing `member` through a new `AuthPort` method so Better Auth stays in `platform/auth` (ADR 0002). The last-admin guard lives in the `organizations` service. Web: `approvals`, `policies` (new), `audit`, `usage`, `settings`.
- **Motivation:** one owner per table and per rule. **Alternatives:** separate `approvals` and `members` slices (reasonable once either grows); `organizations` writing `member` through `@caselens/db` directly (bypasses `AuthPort`).
- **Advantages:** no slice imports another's tables. **Disadvantages:** `actions` will be the second large slice. **Risks:** Better Auth's own member endpoints must stay unusable (D-24).
- **Affected:** new files; `platform/auth`. **Related ADRs:** 0001, 0002, 0005, 0007, 0011. **Migration:** part of the Phase 6 ADR. **Blocking:** yes, to start the Phase 6 backend.

### D-09 Web placement for Phase 6

- **Proposed:** create `shared/ui` with the first Radix primitive; move `RequestProblem` there (consumers: `cases`, `workspace`) and extract the duplicated button style. Create `features/policies` with the `/policies` screen and move the policy reads out of `workspace/queries.ts`. Split the rest of `workspace/queries.ts` only when it becomes hard to read (ADR 0009 amendment).
- **Motivation:** P-05, P-06. **Alternatives:** leave `RequestProblem` in `auth` (works; wrong owner).
- **Advantages:** each move happens when its file changes anyway. **Disadvantages:** none material. **Risks:** the root layout must keep not reaching Axios or Zod (`web-layout-no-api-client`).
- **Affected:** `features/{auth,cases,workspace}`, `shared/ui`, new `features/policies`. **Related ADRs:** 0009. **Migration:** M-5, M-6. **Blocking:** no.

### D-10 Depth limit four

- **Current:** four folders inside `src/`, route groups excluded (ADR 0001 amendment); `web-conventions.test.ts` checks `apps/web/src` only.
- **Proposed:** keep four and keep the check's scope. Deepest paths today: three in the web app, two in the API. Phase 6's workspace may group components (`components/<group>/`), which needs the fourth level.
- **Alternatives:** three (blocks component grouping); none (allows deep nesting); check every `src/` (see D-06, not proposed). **Migration:** none. **Blocking:** no.

### D-11 Keep `platform/`

- **Proposed:** keep the name and the definition in [target, section 4.3](target-architecture.md#43-platform-defined): application-wide technical capabilities that know no feature. Reject `infrastructure/`, `shared/`, `core/`.
- **Motivation:** accurate, recorded, enforced by D-06. **Migration:** none. **Blocking:** no.

### D-12 Stale documents

- **Proposed corrections:** `apps/api/src/features/actions/README.md` and `usage/README.md` (planned `schema.ts`, phase targets); `apps/api/README.md` (`app.ts` "creates feature services"); ADR 0007 operator list by a dated amendment (`inArray`, `isNotNull`, `lt` are also exported); `apps/web/src/features/approvals/README.md` ("target: Phase 5").
- **Motivation:** documentation describes the implementation (governance practice 4). **Blocking:** no. **Migration:** M-0.

### D-13 `platform/db`

- **Current:** README-only; its text is stale (says `buildApp` creates the services).
- **Proposed:** keep the folder (PRD 7.1 and ADR 0001 name it) and correct the sentence to name `runtime.ts`. **Alternative:** delete the folder by an ADR 0001 amendment. **Blocking:** no.

### D-14 Idempotency for Phase 6 commands

- **Current:** only `POST /sessions/:id/messages` is idempotent (`clientMsgId`, unique constraint). The web client sets `idempotency-key` when asked (`shared/api-client/index.ts:150`); the API ignores it.
- **Proposed:** `idempotencyKey` in the contracts request body of `POST /sessions/:id/actions`; a unique `(organization_id, session_id, idempotency_key)` constraint; the action row stores the requester id and a hash of the request. A repeat by the same actor with the same hash returns the stored result with the same status; a different actor or hash answers `409`; a repeat while the action is `executing` answers "in progress" and never calls the port again. The replay lookup runs after the visibility check (D-23). The key sent to the executor port is server-generated (the action id), never the client key. Remove the unused header parameter from `apiSend` when actions are wired.
- **Motivation:** PRD 5.4 and 8.3. A client key passed to a provider whose keys are scoped per merchant account could collide across tenants.
- **Alternatives:** a generic header middleware (rejected: needs its own storage and semantics for every route).
- **Touches:** API (new field), Exp (Gate A list), Sch (constraint, columns), Run. **Blocking:** yes, for actions.
- **Decided (2026-12-03):** accepted. PRD 8.3 was checked: the key is a request field, not a header.

### D-15 Two-phase action execution

- **Proposed:** the executor call runs between two transactions, never under the session lock: Tx A (lock-first, D-04) decides and writes `executing` with `attempt = 1`; the port runs with the server key and the tenant context from the row; Tx B records `executed` or `failed` only `WHERE status = 'executing' AND attempt = n`, appends `action.result`, patches the card and audits. A recovery sweep claims an `executing` row older than a threshold by incrementing `attempt` under the session lock, then re-invokes the port. Expiry is enforced at decision time (D-23); a sweep only marks `pending_approval` rows past `expires_at` as `expired`.
- **Motivation:** PRD 8.2 lists `executed, denied, pending_approval, rejected, expired, failed` and no in-flight state; without one, a crash between decision and result is unrecoverable. Without the attempt fence, a slow live executor and the sweep both write a result.
- **Tenant isolation:** both sweeps are new cross-organization queries. ADR 0007's amendment requires each to get its own amendment, guard (a text test like `reaper.test.ts`) and two-organization integration test.
- **Alternatives:** execute inside the transaction (holds the lock during an external call; rejected).
- **Touches:** Sec, Ten, Sch (`executing` status, `attempt`), Run. **Blocking:** yes, for actions.
- **Decided (2026-12-03):** accepted without the recovery sweep, which waits for a non-mock executor; only the expiry sweep is built. Until then an action left `executing` by a crash or a failed second transaction stays there.

### D-16 Case visibility by role

- **Current:** ADR 0007 assumption: `tier1` sees assigned cases, `tier2` and `manager` all, `admin` none (`403`); hidden is `404`.
- **Needed:** PRD 3.5 gives "View audit and replay: own cases" to tier 1 and "No case actions" to admin. Approvals and audit routes depend on the answer.
- **Touches:** Sec, Ten (within an organization). **Blocking:** yes, for approvals and audit authorization tests.
- **Decided (2026-12-03):** confirmed as in ADR 0007. It covers cases only; who reads audit, replay and usage is still open (ADR 0013).

### D-17 Self-approval

- **Question:** the PRD does not say whether a requester whose role allows the amount may approve their own pending request. **Recommended:** no, until the PRD owner decides; the server compares the stored requester id with the approver's principal, never a request field. **Blocking:** yes, for approvals.
- **Decided (2026-12-03):** no self-approval.

### D-18 Approval queue freshness

- **Proposed:** the approvals queue polls with TanStack Query (on focus, and at an interval while visible); `approval.updated` refreshes only the requester's own card through the session stream. **Alternative:** an organization-level stream (new gateway, new authorization; larger than the need). **Blocking:** no.

### D-19 Export snapshot tests

- **Proposed:** extend the existing `packages/contracts/src/index.test.ts` and `packages/renderer/src/index.test.ts` to snapshot the sorted export names of `src/index.ts`, so a removed or renamed export fails `pnpm test`; additions still go through the ADR 0008 review. **Motivation:** ADR 0008 says only the catalog is mechanical. **Touches:** tests only; no export changes. **Migration:** M-7, the first commit of the Phase 6 Gate A review. **Blocking:** no.

### D-20 Derived server shapes

- **Proposed:** `Session` and `RunSummary` become `contracts` types extended with the picked row fields they add, instead of hand-written interfaces (ADR 0002 rule 4). **Migration:** alongside D-07, which touches `runs/service.ts`. **Blocking:** no.

### D-21 `PACKAGE_NAME` wiring

- **Proposed:** remove the imports and `LINKED_PACKAGES` from `main.ts` and the footer from `app/page.tsx` when those files next change; keep the exports (Gate A). Update `app/page.test.tsx` if it asserts the footer. **Blocking:** no.

### D-22 Leave as is

- **Proposed:** accept [target, section 15.3](target-architecture.md#153-leave-as-is). Anything on it changes only with new evidence and a new decision.

### D-23 Server-bound action requests

- **Current:** none (Phase 6). The threat model binds agent ports on the server and never takes ids from tool arguments; nothing yet carries that rule into the action path.
- **Proposed, for the Phase 6 ADR:** the request carries `elementId`, `surfaceRev` and `idempotencyKey`. The service checks case visibility first (hidden answers `404`), then reads the offered action and its arguments from the stored surface; a revision mismatch answers `409`, so the click is bound to what the human saw. Target ids (order, customer) are resolved from the session's case, scoped by `organizationId`. The action registry validates arguments against server data (for example amount within the order total, currency of the organization). The effect summary is computed from the validated arguments; with none, approval is disabled. An approval decision is a conditional update under the session lock (`status = 'pending_approval' AND expires_at > now()`, database time); the approver is looked up by `(organizationId, approvalId)` and must see the case; the requester is re-authorized at execution.
- **Decided (2026-12-03):** limits come from the policy active at decision time; the audit row of the request stores the limits as they were then.
- **Decided (2026-12-03), request fields:** follow PRD 8.3 (`idempotencyKey`, `surfaceId`, `elementId`, `args`) and add `surfaceRev`. This replaces the proposal above, which sent neither `surfaceId` nor `args` and did not name the conflict. The server resolves `surfaceId` inside the caller's session and organization, rejects `args` that differ from the stored ones and executes only the stored ones.
- **Decided (2026-12-03), executor input:** the executor also receives the organization, a recorded departure from PRD 9.2. Its idempotency key is the server-generated id of the action row, never the client's key.
- **Motivation:** the stored surface proves only that the model offered something; prompt injection can make it offer a refund against another order or an inflated amount.
- **Touches:** Sec, Ten, API (request shape). **Blocking:** yes, for actions.

### D-24 Better Auth mount

- **Current:** `platform/auth/http.ts:20-38` forwards every `GET` and `POST` under `/api/v1/auth/*`; the organization plugin is enabled (`better-auth.ts:52-64`). Which plugin endpoints answer, and what they return, is not verified.
- **Proposed:** inventory the reachable endpoints with a test, then allow at the mount only those the product uses (sign-in, sign-out, get-session, and any the web client calls); everything else answers `404`.
- **Motivation:** Phase 6 member writes assume Better Auth's own member endpoints are unusable. **Touches:** Sec. **Migration:** M-8, before members. **Blocking:** no.

### D-25 CSRF before actions

- **Current:** the origin hook lets a mutating request without `Origin` pass (`platform/http/index.ts:18`); the CSRF token is deferred to Phase 7 (ADR 0005, 0007, 0011).
- **Decided (2026-12-03):** a mutating `/api` request without `Origin` is rejected before actions ship (roadmap M-13); the CSRF token stays in Phase 7.
- **Question:** Phase 6 ships the first routes with external effects. Either record that the deferral still holds for them, or move the token (or reject a mutating request without `Origin`) before actions ship. **Recommended:** the owner decides; the Phase 6 ADR states the answer. **Blocking:** yes, for actions.

### D-26 Same `404` message in datasets

- **Current:** `datasets/service.ts:91-92` answers "Session not found" for a missing session and "Case not found" for a hidden one, which tells a same-organization user that a session exists. Ids are random, so the impact is small.
- **Proposed:** use `sessions.getVisibleSession`, which answers "Session not found" in both cases. **Migration:** M-9, alongside. **Blocking:** no.

## C. Traceability of existing decisions

| Existing decision or convention                                                        | Evidence                                         | Assessment                       | Proposed action                                               |
| -------------------------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------- | ------------------------------------------------------------- |
| Modular monolith, no brokers or queues                                                 | ADR 0001; PRD 5.4, 6.3; `main.ts`                | Keep                             | —                                                             |
| Vertical slices in `features/`, cross-cutting code in `platform/`                      | ADR 0001; `apps/api/src`                         | Keep                             | Define `platform/` (D-11)                                     |
| README-only future folders (amendment 2026-12-02)                                      | ADR 0001; 9 such folders                         | Keep                             | Correct stale texts (D-12, D-13)                              |
| Depth 4, route groups excluded (amendment 2026-12-03)                                  | ADR 0001; `web-conventions.test.ts`              | Keep                             | — (D-10)                                                      |
| A feature holds what it needs; banned module names (amendment)                         | ADR 0001; section 6 counts                       | Keep for the API                 | Web: superseded by ADR 0016                                   |
| PRD 7.5.3 file set with `schema`                                                       | PRD; no `schema.ts` exists                       | Retire (already departed)        | Correct slice READMEs (D-12)                                  |
| PRD 7.5.7 depth 3                                                                      | PRD; ADR 0001 amendment                          | Replaced (recorded)              | —                                                             |
| Acyclic package graph, vendor isolation                                                | ADR 0002; `.dependency-cruiser.cjs`              | Keep                             | —                                                             |
| Env only in `platform/config`                                                          | ADR 0002; ESLint `caselens/env-access`           | Keep                             | —                                                             |
| Shared types inferred from contracts; no duplicates (rule 4)                           | ADR 0002; `Session`, `RunSummary` hand-written   | Keep                             | Derive them (D-20); contracts as DTOs (D-02)                  |
| API features only through `index.ts` (rule 7)                                          | ADR 0002; `api-feature-isolation`                | Keep, refine                     | Add type-only rule (D-06)                                     |
| Source exports, no package builds                                                      | ADR 0002; Turborepo "Just-in-Time" packages      | Keep                             | —                                                             |
| dependency-cruiser plus ESLint core for boundaries                                     | ADR 0003                                         | Keep                             | New rules by amendment (D-06)                                 |
| Exact pins, release-age gate, TS 6 hold                                                | ADR 0004, 0009                                   | Keep                             | —                                                             |
| Better Auth behind `AuthPort`                                                          | ADR 0005, 0007; `platform/auth`                  | Keep                             | Services stop loading it (D-05); mount allowlist (D-24)       |
| SSE same origin, headers, rewrite constraints                                          | ADR 0006 and amendment                           | Keep                             | —                                                             |
| Organization scoping in every repository; `findStale` exception                        | ADR 0007 and amendment                           | Keep                             | Explicit sweep scope (D-07); new sweeps recorded (D-15)       |
| Services open transactions; repositories hold queries                                  | ADR 0007; `apps/api/CLAUDE.md`                   | Keep                             | —                                                             |
| `@caselens/db` re-exports a list of operators                                          | ADR 0007; `packages/db/src/index.ts:3`           | Amend (list stale)               | Dated amendment (D-12)                                        |
| Case visibility by role                                                                | ADR 0007 (assumption)                            | Needs owner                      | D-16                                                          |
| CSRF token deferred to Phase 7                                                         | ADR 0005, 0007, 0011                             | Revisit for actions              | D-25                                                          |
| Generative UI runtime, three validation layers                                         | ADR 0008                                         | Keep                             | Server-bound action arguments (D-23)                          |
| Gate A and additive exports                                                            | ADR 0008, 0011                                   | Keep, refine                     | Export snapshots (D-19)                                       |
| "Eval case that fails without it" for catalog additions                                | ADR 0008; `packages/evals` empty                 | Keep; no mechanism until Phase 7 | —                                                             |
| Server Components for shells; browser fetching; no BFF, route handlers, Server Actions | ADR 0009                                         | Keep                             | —                                                             |
| Typed API layer in `shared/api-client`; Axios transport                                | ADR 0009 and amendments                          | Keep                             | Remove unused idempotency header later (D-14)                 |
| Split `queries.ts` into `<resource>-queries.ts` (amendment 2026-12-03)                 | ADR 0009                                         | Superseded by ADR 0016           | `api/` and `hooks/` in the web app                            |
| Deferred: `shared/ui`, `error.tsx`, `server-only`, `zod` in web                        | ADR 0009 deferred table                          | Keep                             | `shared/ui` in Phase 6 (D-09)                                 |
| Agent ports, no acting tool, budgets                                                   | ADR 0010                                         | Keep                             | —                                                             |
| Session lock first; executor fencing                                                   | ADR 0011                                         | Keep, strengthen                 | `inLockedTransaction` (D-04); action attempt fence (D-15)     |
| Single API process                                                                     | ADR 0011                                         | Keep                             | —                                                             |
| Browser sequencer; web owns `EventSource`                                              | ADR 0012                                         | Keep                             | —                                                             |
| Integration suites in `src/testing`, unit tests colocated                              | `apps/api/CLAUDE.md`; architecture principles    | Keep                             | Pure Phase 6 rules get colocated unit tests                   |
| Frontend `app → features → shared`, `@/` alias, no `../../`                            | frontend architecture; boundary and ESLint rules | Keep                             | —                                                             |
| Every response parsed by a contracts schema                                            | code habit; PRD 5.4                              | Keep, test                       | Route-wide response test (D-03); JSON field projection (D-02) |
| Idempotency keys on mutating commands                                                  | PRD 5.4, 8.3; API ignores the header             | Not met                          | D-14                                                          |

## D. How an accepted decision is recorded

| Decision                                           | Record                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| D-01, D-03, D-05, D-09 to D-11, D-20 to D-22, D-26 | None: they keep recorded rules or change only code and tests                                 |
| D-02                                               | `apps/api/CLAUDE.md`                                                                         |
| D-04, D-25                                         | One amendment to ADR 0011; D-25 also in ADR 0013                                             |
| D-06                                               | One amendment to ADR 0003; `apps/api/CLAUDE.md` changes with the rules                       |
| D-07, D-12, D-16, D-15's sweep                     | One amendment to ADR 0007; D-16 also in the root `CLAUDE.md`; D-12's READMEs corrected       |
| D-08, D-14 to D-18, D-23, D-25                     | [ADR 0013](../adr/0013-actions-and-approvals.md). It approves no export: Gate A is still due |
| D-13                                               | `platform/db/README.md`                                                                      |
| D-14 (`apiSend` header)                            | One amendment to ADR 0009                                                                    |
| D-19                                               | One amendment to ADR 0008                                                                    |
| D-24                                               | One amendment to ADR 0005                                                                    |

## E. What the review changed

The `software-architect` and `security-engineer` agents read the first draft of the four documents and the code; neither ran commands. Their findings were checked against the code before use.

| Finding                                                                                                     | From      | Change                                                                       |
| ----------------------------------------------------------------------------------------------------------- | --------- | ---------------------------------------------------------------------------- |
| A top-level key-set test misses the nested `RunSummary` leak                                                | Architect | D-03 and M-1: deep equality with `Schema.parse(body)` over enumerated routes |
| A serializer compiler sends an undeclared status (the `202` of `POST /messages`) unstripped                 | Both      | D-03: serializer deferred; its requirements recorded                         |
| `LockedSession` misses the `audit` and `datasets` FK writers; `lastSeq` goes stale; tests pass bare `tx`    | Architect | D-04: `inLockedTransaction` helper plus a text test                          |
| Numeric thresholds conflict with `CLAUDE.md` and ADR 0001, and current code already exceeds them            | Architect | D-01: no numbers; target section 6 rewritten                                 |
| Extending the depth check fails on `__snapshots__` and on `packages/config`                                 | Architect | D-06, D-10: not proposed                                                     |
| `platform/validation` names request parsing backwards; the auth import comes only from `meRoutes`           | Architect | D-05: move `meRoutes`; no new folder; alongside                              |
| `maintenance.ts` moves shared closure state; the optional sweep scope defaults to every tenant              | Both      | D-07: `Pick` plus `reapAll` and `reapInOrganization`; no split               |
| Members write a Better Auth table                                                                           | Architect | D-08: through `AuthPort`; last-admin guard placed                            |
| Client idempotency key reaches the executor port; replay before authorization                               | Security  | D-14: server key; actor and request hash; visibility first                   |
| Action targets and arguments come from the model-authored surface                                           | Security  | D-23 (new)                                                                   |
| Recovery and expiry sweeps are new cross-organization queries; re-execution unfenced                        | Security  | D-15: attempt fence; sweeps recorded; target invariants corrected            |
| Approval expiry enforced only by the sweep                                                                  | Security  | D-23: conditional update with `expires_at > now()`                           |
| `z.object` does not strip inside `JsonObject` fields                                                        | Security  | D-02: explicit projection; assessment section 9 corrected                    |
| Better Auth mount forwards every endpoint                                                                   | Security  | D-24 (new)                                                                   |
| CSRF deferral reaches the first routes with external effects                                                | Security  | D-25 (new)                                                                   |
| Datasets `404` message differs for a hidden case                                                            | Security  | D-26 (new); target invariant narrowed                                        |
| Citation `app.ts:234` and `app.ts:152-243` do not exist; 16 integration suites, not 15; other factual slips | Both      | Assessment and register corrected                                            |
| Before-Phase-6 set too large                                                                                | Architect | Roadmap: M-0 trimmed, M-1 fixed, lock helper; the rest alongside or dropped  |

Not adopted: the security engineer's preference for a separate `runs/maintenance.ts` (D-07 records the disagreement); the list of further invariants it proposed for the threat model is carried as a recommendation in [target, section 14.2](target-architecture.md#142-what-the-target-adds), not verified here.
