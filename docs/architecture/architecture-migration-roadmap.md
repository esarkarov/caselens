# CaseLens architecture migration roadmap

- Date: 2026-12-03. Status: **decisions accepted by the owner on 2026-12-03** ([register](architecture-decision-register.md#owner-decisions-2026-12-03)). The records of M-0 are written. M-0, M-1, M-2, M-4, M-5, M-7, M-8 and M-13 are done (M-4 with slice S5, M-5 with slice S6); the remaining steps start with Phase 6 or follow it. Phase 6 is done; the [Phase 7 slices](#phase-7-slices) were decided on 2026-12-22.
- Evidence: [architecture assessment](architecture-assessment.md). Target: [target architecture](target-architecture.md). Decisions: [decision register](architecture-decision-register.md).
- This version includes the challenge by the `software-architect` and `security-engineer` agents ([register, section E](architecture-decision-register.md#e-what-the-review-changed)). The before-Phase-6 set shrank from five code steps to two.

## 1. Shape of the plan

There is no big migration. The structure already matches the target; the work is two small mechanisms before Phase 6 and a few moves alongside it, each timed so that no code is changed twice.

| When                                         | Steps                          | Why then                                                                                          |
| -------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| **Before Phase 6, required**                 | M-0                            | Records written; every blocking decision is answered                                              |
| **Before Phase 6 feature code, recommended** | M-1, M-2                       | Each closes a convention that Phase 6 would multiply: new routes (M-1), new session writers (M-2) |
| **Alongside Phase 6**                        | M-3 to M-11, M-13              | The code changes for Phase 6 anyway; the move rides on that change                                |
| **After Phase 6**                            | M-12                           | Measurement-driven; Phases 7 and 8                                                                |
| **Never**                                    | [section 6](#6-never-rejected) | Rejected in the target or by the review                                                           |

**The smallest set that unblocks the owner is M-0.** Nothing structural blocks Phase 6. M-1 and M-2 are recommended because a forgotten response parse leaks server fields and a forgotten session lock deadlocks; both failure modes multiply with Phase 6's routes and writers.

### Phase 6 footprint

From PRD 10.1 and 8.3, ADR 0011 (moved scope) and the code, Phase 6 will change:

| Area               | Backend                                                                                                            | Frontend                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Actions, approvals | new `actions` slice, migrations, contracts additions; `surfaces` (card patch), `events` (new event types), `audit` | `workspace` (`describeAction`, action dispatch), new `approvals`               |
| Interactions       | `runs` (agent-routed interactions start a run)                                                                     | `workspace` (`dispatch` for `agent` routes)                                    |
| Log and replay     | `events` (`GET /sessions/:id/log`), `audit` (`GET /audit`)                                                         | new `audit`                                                                    |
| Queue, policies    | `cases` (filters exist)                                                                                            | `cases` (filters in the URL), new `policies`                                   |
| Usage, members     | `usage`, `organizations`, `platform/auth` (`AuthPort` member writes)                                               | new `usage`, `settings`                                                        |
| Shell              | —                                                                                                                  | `app/` segments, `error.tsx`, `not-found.tsx`, navigation by role, `shared/ui` |

Nearly every slice changes in Phase 6, so a pre-Phase-6 reorganization would be churn. Only the steps that make Phase 6 code correct by construction come first.

## 2. Rules for every step

1. One reviewable change per step; a step may be one or two commits. Commit messages are Conventional Commits with a header of at most 72 characters; the owner stages and commits (commit plan with explicit `git add` paths in double quotes).
2. **No behaviour change unless the step says so.** A changed test expectation in a refactoring step is a stop sign.
3. A boundary rule changes in the same commit as its fixture test in `tests/repo` and the ADR amendment that justifies it.
4. Regression baseline after each code step, in CI order: `pnpm format:check`, `lint`, `typecheck`, `test`, `check:boundaries`, `db:migrate`, `test:integration` (243 tests), `build`, then `test:e2e` (11 tests).
5. Accepted ADR text is never rewritten; each step names its amendment.

## 3. Steps before Phase 6

### M-0 Decisions and documents (required)

| Field        | Content                                                                                                                                                                                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | Record only decisions that change a rule ([register, section D](architecture-decision-register.md#d-how-an-accepted-decision-is-recorded)); correct stale documents (D-12, D-13); add the D-02 sentences to `apps/api/CLAUDE.md`; draft the Phase 6 ADR with D-08, D-14 to D-18, D-23, D-25 and the Gate A export list |
| Dependencies | Owner answers to the register (given 2026-12-03)                                                                                                                                                                                                                                                                       |
| Affected     | `docs/adr/`, `apps/api/CLAUDE.md`, `apps/api/README.md`, slice READMEs, `platform/db/README.md`                                                                                                                                                                                                                        |
| Complexity   | **S**: text only; driven by the number of accepted decisions                                                                                                                                                                                                                                                           |
| Risk         | Low. `tests/repo/src/claude-docs.test.ts` checks links in the Claude Code files it covers                                                                                                                                                                                                                              |
| Tests        | `pnpm format:check`, `pnpm test` (claude-docs)                                                                                                                                                                                                                                                                         |
| Acceptance   | Every accepted rule change has its record; no accepted ADR text changed; the Phase 6 ADR lists every new export                                                                                                                                                                                                        |
| Rollback     | Revert the commit                                                                                                                                                                                                                                                                                                      |
| Commit shape | `docs: record architecture decisions from the stage 1 review`; `docs: correct stale slice and platform readmes`                                                                                                                                                                                                        |

### M-1 Response shapes and cheap boundary rules (D-03, D-06)

| Field        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | (a) `apps/api/src/testing/response-shapes.int.test.ts`: collect the routes `buildApp` registers through `onRoute`; fail when a route under `/api/v1` (other than the auth mount and SSE) has no case; for each case and each success status the route sends (`POST /sessions/:id/messages` sends `200` and `202`), assert `expect(body).toEqual(Schema.parse(body))`. (b) Rules `api-platform-no-features` and `api-feature-type-only`, with fixture violations including an inline `import { type X }` |
| Dependencies | M-0 (D-03, D-06 accepted)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Affected     | `apps/api/src/testing/` (new suite), `.dependency-cruiser.cjs`, `tests/repo/src/boundaries.test.ts`, `tests/repo/src/fixture-repo.ts`, `apps/api/CLAUDE.md`                                                                                                                                                                                                                                                                                                                                             |
| Complexity   | **S**: 13 routes and their fixtures; two rules that the code already satisfies                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Risk         | Low. A rule might match test files; scope it to non-test source. The classification of inline type imports is unverified; the fixture settles it                                                                                                                                                                                                                                                                                                                                                        |
| Tests        | Each new rule fails on its planted fixture. Mutation proof: add a key to a nested object in one response (for example `run.model`) and show the suite fails; register a route without a case and show it fails                                                                                                                                                                                                                                                                                          |
| Acceptance   | `check:boundaries` passes on the real tree and fails on each fixture; both mutation proofs fail as expected; full baseline green                                                                                                                                                                                                                                                                                                                                                                        |
| Rollback     | Revert; no production code touched                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Commit shape | `test(api): pin the response shape of every route`; `feat(boundaries): keep platform free of features and slices type-only`                                                                                                                                                                                                                                                                                                                                                                             |
| Status       | Done: `85e5b74` `test: pin the response shape of every route`; `ba66a78` `feat: keep platform free of features and slices type-only`                                                                                                                                                                                                                                                                                                                                                                    |

### M-2 Lock-first transactions (D-04)

| Field        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | Add `sessions.inLockedTransaction(organizationId, sessionId, work)`; replace the 7 hand-written lock sites and the no-transaction branch in `surfaces/service.ts:63-64`; the executor's `owned()` wraps it and keeps its fence. Add a text test that allows `.transaction(` in `features/**` only in `sessions/service.ts`, `snapshots/service.ts` and the nested savepoint in `datasets/repository.ts`. No SQL change; writer signatures unchanged |
| Dependencies | M-0. Independent of M-1                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Affected     | `features/sessions/service.ts`, new `features/sessions/lock.test.ts`, `features/surfaces/service.ts`, `features/runs/{service,executor}.ts`                                                                                                                                                                                                                                                                                                         |
| Complexity   | **S**: 8 call sites in three slices; no signature change for callers of writers                                                                                                                                                                                                                                                                                                                                                                     |
| Risk         | Medium: lock order is a concurrency invariant. Mitigated by the existing deadlock and fence suites                                                                                                                                                                                                                                                                                                                                                  |
| Tests        | `run-locks`, `executor-fence`, `events`, `event-stream`, `surfaces`, `runs`, `reaper-scope` suites unchanged. Mutation proofs: remove the `FOR UPDATE` inside the helper and show `run-locks` fails; add a `.transaction(` in another slice and show the text test fails                                                                                                                                                                            |
| Acceptance   | No hand-written `lockSession` call remains outside `sessions`; baseline green; both mutation proofs fail as expected                                                                                                                                                                                                                                                                                                                                |
| Rollback     | Revert                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Commit shape | `refactor(api): open session-writing transactions through one helper`                                                                                                                                                                                                                                                                                                                                                                               |
| Status       | Done: `7405293` `refactor: open session-writing transactions through one helper`                                                                                                                                                                                                                                                                                                                                                                    |

## 4. Steps alongside Phase 6

### Phase 6 slices

Decided by the owner on 2026-12-10 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-10-phase-6-step-1-decisions-and-gate-a)). The order is by capability, so each journey lands with what it needs, and the agent offers actions only after the browser handles them. Sizes are S, M or L. S1, S2 and S3 are built ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s3-built-executor-outcomes-and-what-is-enforced)), and so are S4 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s4-built-approvals-and-expiry)) and S5 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-10-slice-s5-built-interactions-and-the-requester-reject)) and S6 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-11-slice-s6-built-the-web-side-of-actions), [ADR 0009 status note](../adr/0009-frontend-stack.md#status-note-2026-12-11-slice-s6-the-shell-and-sharedui)) and S7 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-12-slice-s7-built-agent-proposals-the-requester-reject-and-journeys-1-3-and-4)) and S8 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-14-slice-s8-built-the-approvals-screen-and-journey-2)) and S9 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-15-slice-s9-built-the-log-audit-and-replay-screens-and-journey-5)) and S10a ([ADR 0013 status note](../adr/0013-actions-and-approvals.md#status-note-2026-12-17-slice-s10a-usage-read-side)) and S10b ([ADR 0013 status note](../adr/0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles)) and S10c with M-6 ([ADR 0013 status note](../adr/0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10c-policies-screen-and-the-assigned-to-me-filter)).

| Slice | Content                                                                                         | Steps      | Size | Needs  |
| ----- | ----------------------------------------------------------------------------------------------- | ---------- | ---- | ------ |
| S1    | Auth mount allowlist: sign-in and sign-out only, with a test that first shows today's endpoints | M-8        | S    | -      |
| S2    | Export snapshots for `contracts` and `renderer`                                                 | M-7        | S    | -      |
| S3    | Actions: contracts and sequencer, schema, registry, `decideAction`, mock executor, routes       | M-10       | L    | S2     |
| S4    | Approvals, expiry sweep, member reads through `AuthPort`, runtime wiring                        | M-10, M-11 | M    | S3     |
| S5    | Rest of the runs step, then agent interactions and requester rejection                          | M-4        | M    | S3     |
| S6    | Web shell, `shared/ui`, navigation by role, both dispatch routes, effect summary, actions panel | M-5        | M    | S3, S5 |
| S7    | Agent offers actions and forms; journeys 1, 3 and 4                                             | -          | M    | S6     |
| S8    | Approvals screen; journey 2 and keyboard-only approval                                          | -          | M    | S4, S7 |
| S9    | Session log, audit reads, replay; journey 5                                                     | -          | L    | S4, S7 |
| S10a  | Usage                                                                                           | -          | S    | -      |
| S10b  | Members and roles                                                                               | -          | M    | S1, S4 |
| S10c  | Policies screen and case filters                                                                | M-6        | S    | -      |
| S11   | Final verification: negative requests, all journeys, mutation proofs, documents                 | -          | S    | all    |

- M-3 goes with the first slice that changes one of its four services, M-9 with the first that changes `datasets`.
- The tests listed under M-10 are split between S3 and S4; its five journeys are spread over S7 to S9.
- The journeys run in their own Playwright project on a reset database, because the run tests use every Harbor case.
- Journey 5 opens a closed case, on which a new action request is refused, so S9 has to prepare that case's history in the end-to-end database.

Status (2026-12-18): S11 is built except one point, so Phase 6 is not yet called done. The [verification matrix](phase6-verification.md) finds no open security or tenant-isolation gap, and its two missing tests were added. What blocks it: the journey in which a `tier2` requester is refused their own approval needs an order above the `tier2` limit, which no seed can create because orders are in-memory fixtures; it waits for the owner's decision ([ADR 0013 status note](../adr/0013-actions-and-approvals.md#status-note-2026-12-18-phase-6-closing-slice-s11)). M-3, M-9 and the `app/page.tsx` part of M-11 were never reached by a Phase 6 change and move to the [Phase 7 and 8 backlog](phase7-8-backlog.md).

Status (2026-12-18, later): Phase 6 is done. The blocking journey was built with the owner's choice: the requester is promoted to `tier2` on the members screen after asking, is refused their own approval with `self_approval`, and a manager approves; no seed, fixture or limit changed ([ADR 0013 status note](../adr/0013-actions-and-approvals.md#status-note-2026-12-18-phase-6-closing-slice-s11)).

### Phase 6 departures from the PRD

| PRD                                             | Departure                                                                                       |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 8.3: retry an interrupted or failed run         | Only an interrupted run is retried                                                              |
| 3.5 and 8.3: `admin` may replay                 | `admin` is refused the replay and never sees case content                                       |
| 3.2: edit-then-reapprove proposals are post-MVP | The MVP offers edit, request a revision, send the new draft; 3.3 and 10.1 require draft editing |

The reasons and the other departures are in [ADR 0013](../adr/0013-actions-and-approvals.md).

### Gate P6

Phase 6 feature code starts when M-0 is committed. The actions design is in [ADR 0013](../adr/0013-actions-and-approvals.md). The Gate A list for Phase 6 was approved on 2026-12-10 ([ADR 0013 amendment](../adr/0013-actions-and-approvals.md#amendment-2026-12-10-phase-6-step-1-decisions-and-gate-a)).

### M-3 Services stop loading Better Auth (D-05, D-06)

| Field        | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope        | Move `meRoutes` from `platform/http/index.ts` to `platform/auth/http.ts`; the four services that validate internal input switch to `Schema.parse`; add `api-feature-no-auth-runtime`. **Behaviour change:** an internal input that fails validation answers `500` instead of `400`                                                                                                                                                                                                                                             |
| Dependencies | M-1 (rule fixture pattern); with the first Phase 6 change to one of the four services                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Affected     | `platform/http/index.ts`, `platform/auth/{http,index}.ts`, `app.ts`; services in `audit`, `datasets`, `events`, `runs`; `.dependency-cruiser.cjs`, `tests/repo/src/boundaries.test.ts`                                                                                                                                                                                                                                                                                                                                         |
| Complexity   | **S**: one route move; four call sites change semantics                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Risk         | Low. `startRun`'s own input check becomes a `500` path, but its route already rejects bad bodies with `StartRunRequest`. `decodeCursor` stays a `400`                                                                                                                                                                                                                                                                                                                                                                          |
| Tests        | Existing suites unchanged; one unit test per changed service path asserting a thrown non-`AppError`; rule fixture                                                                                                                                                                                                                                                                                                                                                                                                              |
| Acceptance   | `platform/http` no longer imports `platform/auth`; no non-route feature file loads `platform/auth` at runtime; baseline green                                                                                                                                                                                                                                                                                                                                                                                                  |
| Rollback     | Revert                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Commit shape | `refactor(api): keep better auth out of the feature services`                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Status       | Partly done in P7-S1 (2026-12-22): `meRoutes` moved, the four services use `Schema.parse` (`500`). The rule `api-feature-no-auth-runtime` is not added: four non-route files (`actions/records.ts`, `audit/reader.ts`, `organizations/members.ts`, `usage/service.ts`) have imported `shownMemberName` from `platform/auth` at runtime since S10b; it waits for the owner (backlog B51). Done in P7-S1b (2026-12-22), the owner's option a: `shownMemberName` moved to `platform/member-name` and the rule added with fixtures |

### M-4 Runs: narrow commands, scoped and fault-tolerant sweep, interactions (D-07, D-20)

| Field        | Content                                                                                                                                                                                                                                                                                                                                                                  |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope        | Before adding `POST /sessions/:id/interactions`: narrow `RunsRoutesOptions.runs` to the commands it calls and `app.ts` to `shutdown`; replace `reapStaleRuns(scope?)` with `reapAll()` and `reapInOrganization(organizationId)`; handle errors per run in the sweep, so a failing run is logged and skipped; derive `RunSummary` (D-20). Then add the interactions route |
| Dependencies | Phase 6 ADR (interaction semantics)                                                                                                                                                                                                                                                                                                                                      |
| Affected     | `features/runs/{service,routes,repository,reaper.test}.ts`, `app.ts`, `apps/api/src/testing/reaper-scope.int.test.ts`                                                                                                                                                                                                                                                    |
| Complexity   | **S**: type narrowing and one signature split                                                                                                                                                                                                                                                                                                                            |
| Risk         | Low: shutdown order in `app.ts` `preClose`                                                                                                                                                                                                                                                                                                                               |
| Tests        | `runs`, `reaper-scope`, `run-routes`, `executor-fence` suites; `server.test.ts`, `app.test.ts`; `reaper.test.ts` with its allowlist updated to the new names and still rejecting a route that names either; a sweep whose first run fails still reaps the second, and logs the failure                                                                                   |
| Acceptance   | Routes cannot name the sweep by type; no sweep call without an explicit scope; one failing run no longer ends a sweep; no other behaviour change before the interactions commit                                                                                                                                                                                          |
| Rollback     | Revert the refactor commit independently of the interactions commit                                                                                                                                                                                                                                                                                                      |
| Commit shape | `refactor(api): narrow run commands and make the sweep scope explicit`, `fix(api): skip a run that fails to be reaped`, then `feat(api): …` for interactions                                                                                                                                                                                                             |
| Status       | Done. Per-run error handling: `7ae243b`. Slice S5: the narrowed run commands, `reapAll` and `reapInOrganization`, `Session` and `RunSummary` derived (D-20), the interactions route; see the ADR 0007 status note of 2026-12-10. `app.ts` still receives the whole runs service (stream state, snapshots, `shutdown`); only the routes are narrowed                      |

### M-5 Web `shared/ui` (D-09)

| Field        | Content                                                                                                                                                                                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | With the first Phase 6 screen that needs a Radix primitive: create `shared/ui/button.tsx` (the duplicated style) and move `RequestProblem` to `shared/ui/request-problem.tsx`; update `cases`, `workspace`, `auth`                |
| Dependencies | First Phase 6 screen                                                                                                                                                                                                              |
| Affected     | `shared/ui`, `features/auth/{index.ts,components/request-problem.tsx}`, `features/cases/components/case-list.tsx`, `features/workspace/components/{case-workspace,run-controls}.tsx`, `features/auth/components/sign-in-form.tsx` |
| Complexity   | **S**                                                                                                                                                                                                                             |
| Risk         | Low; the root layout must still not reach Axios or Zod (`web-layout-no-api-client`)                                                                                                                                               |
| Tests        | Add a direct test for `RequestProblem` (gap 3) before moving it; existing component tests; e2e smoke                                                                                                                              |
| Acceptance   | No feature imports `RequestProblem` from `auth`; baseline green                                                                                                                                                                   |
| Rollback     | Revert                                                                                                                                                                                                                            |
| Commit shape | `refactor(web): move shared request errors and buttons to shared ui`                                                                                                                                                              |
| Status       | Done in slice S6: `shared/ui/button.tsx` (Radix `Slot`) and `shared/ui/request-problem.tsx`, with the direct test added first                                                                                                     |

### M-6 Web `policies` feature (D-09)

| Field        | Content                                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | With the `/policies` screen: create `features/policies` with its queries; `workspace`'s renderer host imports policy reads from `@/features/policies`. No further query split |
| Dependencies | Phase 6 `/policies` screen                                                                                                                                                    |
| Affected     | `features/workspace/{queries.ts,use-renderer-host.ts}`, new `features/policies`                                                                                               |
| Complexity   | **S**                                                                                                                                                                         |
| Risk         | Low; query keys must keep their values so cached data and invalidations still match                                                                                           |
| Tests        | `use-renderer-host.test.tsx`, `investigation.test.tsx`; new policies screen tests                                                                                             |
| Acceptance   | No query key changed value; `workspace` holds no policy query                                                                                                                 |
| Rollback     | Revert                                                                                                                                                                        |
| Commit shape | `feat(web): add the policies screen`                                                                                                                                          |
| Status       | Done in slice S10c: `features/policies` holds the policy queries and `findPolicyClause`, with the key values unchanged; the workspace and the replay import it                |

### M-7 Export snapshots for `contracts` and `renderer` (D-19)

| Field        | Content                                                                                                                                |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Scope        | The first commit of the Phase 6 Gate A review: extend the existing `index.test.ts` of each package to snapshot the sorted export names |
| Dependencies | M-0 (amendment to ADR 0008)                                                                                                            |
| Affected     | `packages/contracts/src/index.test.ts`, `packages/renderer/src/index.test.ts`, their new `__snapshots__`                               |
| Complexity   | **S**                                                                                                                                  |
| Risk         | Low. Writing a new snapshot is a Gate A event; the owner approves the first snapshot as the current baseline                           |
| Tests        | Removing an export fails `pnpm test`; CI writes no snapshots                                                                           |
| Acceptance   | Snapshots equal today's exports before any Phase 6 addition                                                                            |
| Rollback     | Revert                                                                                                                                 |
| Commit shape | `test(contracts): snapshot the public exports of contracts and renderer`                                                               |
| Status       | Done in slice S2 ([ADR 0008 status note](../adr/0008-generative-ui-runtime.md#status-note-2026-12-10-export-snapshots-in-place))       |

### M-8 Better Auth mount allowlist (D-24)

**S**, the first Phase 6 slice (S1). First an integration test that lists which `/api/v1/auth/*` endpoints answer with the current configuration; then an allowlist in `platform/auth/http.ts` for `POST sign-in/email` and `POST sign-out`; every other path answers `404`. Why it is first: [ADR 0007 status note](../adr/0007-phase-2-backend.md#status-note-2026-12-10). Tests: the inventory test, sign-in and sign-out e2e. Commit shape: `fix(api): expose only the auth endpoints the product uses`.

Status: done in slice S1 ([ADR 0007 amendment](../adr/0007-phase-2-backend.md#amendment-2026-12-10-g1-observed-and-closed-by-s1)).

### M-9 Same `404` message in datasets (D-26)

**S**, with the first Phase 6 change to `datasets`. `getRowsPage` uses `sessions.getVisibleSession`; the isolation suite asserts the same message for a missing and a hidden session. Commit shape: `fix(api): answer hidden dataset sessions like missing ones`.

Status: done in P7-S1 (2026-12-22). The isolation suite compares a hidden case, a missing session and another organization's session on all nine `/sessions/:id/*` routes; datasets was the only one that told them apart.

### M-13 Require `Origin` on mutating requests (D-25)

**S**, and it lands **before M-10 ships**. Every mutating `/api` request without an `Origin` header answers `403`, the auth mount included. Affected: `platform/http/index.ts`, `app.ts`, the integration harness and the suites that post without an `Origin` (`run-routes.int.test.ts` expects `200` today), `docs/threat-model.md`. This is a behaviour change for non-browser clients. Tests: missing, foreign and allowed `Origin` on a product route and on sign-in; the sign-in and run e2e journeys. Commit shape: `feat(api): require an origin on mutating requests`.

Status: done in `532639b` `fix: reject mutating requests without an origin`.

### M-10 The `actions` slice, built to the target (D-08, D-14, D-15, D-17, D-23)

Phase 6 feature work, listed for sequencing. **L**: new tables, migrations, contracts additions under Gate A, two transactions per execution with an attempt fence, the expiry sweep, server-bound targets and arguments, five Playwright journeys. It depends on M-0, M-1, M-2 and M-13, and on Gate P6. Its pure rule (`decide-action.ts`) gets colocated unit tests; its routes get a case in the response suite from the start; its transactions go through `inLockedTransaction`. The recovery sweep is not part of it (D-15). Acceptance and tests are the PRD Phase 6 list (forged, replayed, edited-argument and over-limit requests; an audit row per decision, with the limits at request time; keyboard-only approval) plus: a replay by another actor answers `409`; a stale `surfaceRev` answers `409`; a `surfaceId` the session's surface does not carry answers `404`, one taken from another session or organization included; `args` with an extra, missing or retyped value are rejected and nothing executes; the executor receives the organization, the stored arguments and `actions.id`, never the client key; a requester cannot approve their own request; limits are read from the policy active at decision time; an approval after `expires_at` fails before the sweep runs; a second transaction at a stale attempt writes nothing; the expiry sweep has a two-organization test.

### M-11 Leftover wiring (D-21)

**S.** Remove `PACKAGE_NAME` imports from `main.ts` and from `app/page.tsx` when each next changes. `app/page.test.tsx` is checked for the footer. Commit shape: `chore(api): drop phase 1 package wiring logs`.

Status: the `main.ts` part is done in slice S4; `app/page.tsx` is still to do.

Status (2026-12-22): done. P7-S1 removed the `app/page.tsx` footer and imports; the `PACKAGE_NAME` exports stay (D-21).

## 5. After Phase 6

### M-12 Measure, then decide

| Item                                | Phase | Trigger and action                                                                                                             |
| ----------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------ |
| First-load waterfall                | 7     | Measure time to first surface with the e2e harness; only then consider an additive response field or the ADR 0009 escape hatch |
| Database pool size                  | 7     | Measure pool waits under streams and runs; make the size configurable if it binds                                              |
| `runs/executor.ts` readability      | 7     | Extract the ending selection and phase sequence only if Phase 7 tracing work needs the seams                                   |
| Production packaging and migrations | 8     | Build a migration entry with `tsup` and ship `packages/db/migrations`; verify the proxy (ADR 0006)                             |
| Row-level security                  | 7     | Threat-model review decides                                                                                                    |
| Zod serializer compiler (D-03 (b))  | 7     | Only if the response suite proves too slow or too easy to skip; then with the requirements recorded in D-03                    |

Phase 7 placement (2026-12-22): the first-load waterfall, the pool size and the serializer question go to P7-S11, and P7-S4 measures its own change to the first load; the executor seams to P7-S8, only if its tracing needs them; row-level security is not adopted ([ADR 0014](../adr/0014-phase-7-security-observability.md), D13). M-3, M-9 and the `app/page.tsx` part of M-11 go to P7-S1.

### Phase 7 slices

Decided by the owner on 2026-12-22 ([ADR 0014](../adr/0014-phase-7-security-observability.md)). The order puts isolation and security first, then the PRD deliverables, measurement, evals, browsers and hygiene, and the threat review and Gate C last. Sizes are S, M or L. Gate A "none" means no export of `contracts`, `catalog` or `renderer` and no catalog snapshot change. The target of every backlog item is in the [backlog](phase7-8-backlog.md#phase-7-targets).

| Order | Slice  | Content                                                                                                                                                                                                  | Size | Needs                      | Decisions    | Gate A                      | Migration       |
| ----- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------- | ------------ | --------------------------- | --------------- |
| 1     | P7-S0  | Record the Phase 7 decisions; trim the root `CLAUDE.md` (B58)                                                                                                                                            | S    | owner answers              | all          | none                        | no              |
| 2     | P7-S1  | M-9 (B12), M-3 (B51), M-11 remainder (B52), `config-is-tooling-only` fixture (B53); the error handler stops logging query values on a `5xx` (F1); the guard allows `git archive` to the scratchpad (B50) | M    | S0                         | D6, D10, D12 | none                        | no              |
| 3     | P7-S2  | Rate limits (B2), Better Auth's limiter off (F2), the web names a `429` (F8)                                                                                                                             | M    | S0                         | D2           | none                        | no              |
| 4     | P7-S5  | Audit completion: sign-in (B6), refused role changes (B3), repeated denials (B4), atomic `appendOnce` (B5), escalation reason (B14), read logging (B7)                                                   | M    | S2                         | D3           | none                        | no              |
| 5     | P7-S3  | CSRF token (B1), the web client sends it, integration helpers updated                                                                                                                                    | M    | S0                         | D1           | none                        | no              |
| 6     | P7-S4  | CSP report-only then enforced, security headers on web and API (B8, F3), `Secure` cookies on an `https` base (B9), first-load measured before and after                                                  | M    | S0                         | D4           | none                        | no              |
| 7     | P7-S6  | Daily run cap, monthly spend ceiling with the organization lock (F5), kill switch (F7)                                                                                                                   | M    | S0                         | D9           | none                        | yes             |
| 8     | P7-S7  | Logging fields and policy, readiness with the event feed (S1)                                                                                                                                            | M    | S1                         | D6           | none                        | no              |
| 9     | P7-S8  | OpenTelemetry traces, server counters, development collector and viewer                                                                                                                                  | M    | S7                         | D6           | none                        | no              |
| 10    | P7-S10 | Stuck-`executing` detection (B19), sweep backoff (B20), expired-unswept sum (B15), `rowSelect` bound (B26)                                                                                               | S    | S7, S8                     | D5           | none                        | no              |
| 11    | P7-S11 | Measure: first phase event and surface, p95 dataset page, streams per instance, pool waits, access paths (B30 to B34, B39); budgets; indexes only where measured                                         | M    | S7, S4                     | none         | none                        | maybe (indexes) |
| 12    | P7-S9a | Eval runner on the fake runner: labeled dataset (F6), deterministic graders, baselines, three repeats, report                                                                                            | M    | labels approved (O5)       | D6b          | none                        | no              |
| 13    | P7-S9b | First live eval run, with a hard budget and a printed estimate                                                                                                                                           | M    | S9a, owner smoke (O1), D6b | D6b          | none                        | no              |
| 14    | P7-S9c | Judge, calibrated against owner-labeled samples                                                                                                                                                          | S    | S9b                        | D6b          | none                        | no              |
| 15    | P7-S13 | axe on every screen, Firefox and WebKit (B41), the owner's NVDA script (B40), card texts (B43), Approve hidden on one's own request                                                                      | M    | S3                         | D7, D11      | B43 is behaviour, no export | no              |
| 16    | P7-S14 | Flaky tests listed in the CI summary (F4), secret scan of the web bundle, B54 to B57                                                                                                                     | S    | S0                         | D8           | none                        | no              |
| 17    | P7-S12 | Threat-model review (B18), B10, B11, B16, B17, every PRD 9.3 row mapped to a passing test, fault and adversarial gaps added as tests, supply-chain status (B45, B47)                                     | M    | S2 to S14                  | D13          | none                        | no              |
| 18    | P7-S15 | Gate C: verification matrix, security, fault and eval reports, clean copy, all journeys, mutation proofs, documents                                                                                      | S    | all                        | -            | none                        | no              |

- **Dependencies.** S0 before everything. Security front: S1, S2, S5 (its audit rows are bounded by S2's limits), S3, S4. S6 needs only S0. S7 needs S1 (F1); S8 needs S7; S10 needs S7 and S8 (its counter); S11 needs S7 and comes after S4, which measures its own change. S9a, S9b and S9c run in that order. S13 needs S3, whose unprefixed local cookie name the WebKit project relies on. S12 reviews S2 to S14. S15 is last.
- **Failed sign-in counter.** S5 runs before S8, so S5 writes the log line of a failed sign-in and S8 adds its counter with the other server counters (owner, 2026-12-22).
- **Evals.** Live runs are manual only in Phase 7, a departure from PRD 9.5 ([ADR 0014](../adr/0014-phase-7-security-observability.md#d6b-evals-p7-s9a-p7-s9b-p7-s9c)); a scheduled live run with a spend cap is Phase 8 (backlog B59).
- **P7-S1 status (2026-12-22):** done except one rule. Built: F1 (failure logs), M-9, M-11, the `config-is-tooling-only` fixture, the D12 guard form; M-3 without `api-feature-no-auth-runtime`, which conflicts with the code (M-3 status, backlog B51). From P7-S2 on, each slice starts by checking the previous slice's commits with `git archive` into the scratchpad.
- **P7-S1b status (2026-12-22):** an added slice between S1 and S2 that fixes the live-model failure of the owner's first smoke run and closes the S1 leftovers. Built: no reasoning crosses a phase and the SDK prints no provider error ([ADR 0010 amendment](../adr/0010-agent-integration.md#amendment-2026-12-22-no-thinking-crosses-a-phase-and-a-provider-error-stays-in-the-package-p7-s1b)); `api-feature-no-auth-runtime` with `platform/member-name` (M-3 done, B51); startup and admin dataset tests; flaky-test causes for `run-routes` and the gallery. Open: the owner's smoke rerun (O1), the owner's check results, CI, `audit.yml` and Dependabot (O2, O3), B55 and B56 (not reproduced, P7-S14). Details in the [backlog](phase7-8-backlog.md#closed-in-p7-s1b-2026-12-22).
- **Owner tasks:** O1 live smoke before S9b; O2 the Phase 6 owner checks and the push before S1; O3 the supply-chain checks before S12 and S15; O4 the NVDA pass in S13; O5 label approval before S9a merges and a budget before S9b; O6 new dependencies before S8.

## 6. Never (rejected)

Renaming `platform`, `components/` or `api-client`; feature `api/`, `hooks/`, `model/`, `services/`, `types/`, `utils/`, `domain/` folders; backend `controllers/`, `dto/`, `mappers/`, `repositories/`, `routes/`, `schemas/` folders; `widgets/` and `entities/`; a DI container; repository interfaces; numeric folder thresholds; a `platform/validation` folder; a `runs/maintenance.ts` split; extending the depth check to every `src/`; moving integration suites out of `src/testing`; a big-bang rewrite.

## 7. Dependencies between steps

```text
M-0 ──┬─► M-1 ──┬──────────────► Gate P6 ─┬─► M-13 ──► M-10 (actions)
      └─► M-2 ──┘                         ├─► M-3 (first change to a validating service)
                                          ├─► M-4 (with interactions)
                                          ├─► M-5 (first screen)
                                          ├─► M-6 (/policies)
                                          ├─► M-7 (first commit of the Gate A review)
                                          ├─► M-8 (before members)
                                          ├─► M-9 (first datasets change)
                                          └─► M-11
```

## 8. Milestones

| Milestone          | Reached when                                                                                                                                              |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Decisions recorded | M-0 committed; ADR 0013 and the amendments in place                                                                                                       |
| Phase 6 ready      | M-1 and M-2 merged (or explicitly deferred by the owner); baseline green                                                                                  |
| Phase 6 structure  | M-3 to M-11 and M-13 merged with their Phase 6 features; every new route has a response-suite case; every new session-writing transaction uses the helper |
| Phase 7 inputs     | M-12 measurements recorded                                                                                                                                |

## 9. Verification strategy

- **Per step:** the baseline in section 2, plus the step's own tests; for refactoring steps, unchanged test expectations.
- **Characterization before change:** the M-1 response suite before any Phase 6 route; a `RequestProblem` test before M-5.
- **Mutation proofs:** each new boundary rule fails on a planted fixture; a nested extra key fails the response suite; removing the lock fails the deadlock suite; a stray `.transaction(` fails the M-2 text test.
- **Clean copy:** run the sequence once from a clean copy of the tree after M-2, since it changes a runtime path.
- **Known gaps** that no step closes: no lint for `dangerouslySetInnerHTML` or `'use server'`; `organizationId` in every query stays a convention backed by the isolation suite.
