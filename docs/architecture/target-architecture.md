# CaseLens target architecture

- Date: 2026-12-03. Status: **proposal for owner review**. Nothing here is approved or applied.
- Basis: [architecture assessment](architecture-assessment.md) (findings F-01 to F-16). Companions: [decision register](architecture-decision-register.md), [migration roadmap](architecture-migration-roadmap.md).
- Authority: this document proposes. Accepted ADRs and CLAUDE.md win wherever they disagree with it. Each proposal that needs an owner decision is listed in the register as `D-P…`. Accepted ADR text is never rewritten; approved items become new ADRs or dated amendments.

## 1. Direction in one paragraph

Keep the architecture. CaseLens stays a modular monolith: one Next.js app, one Fastify process, one PostgreSQL database, vertical slices on the server, ports around the agent, a per-session ordered event log delivered over SSE, and a closed, validated component catalog. The target adds only what Phases 6 to 8 need and tightens three seams that today rest on convention: the session lock, the `runs` slice, and the service-to-HTTP dependency. It designs the one part with no code yet (actions and approvals) before anyone writes it, and it moves measurement and packaging earlier so Phase 7 and Phase 8 hold no surprises.

## 2. Principles carried forward

These are existing decisions. The target does not reopen them.

1. The agent proposes; a human approves; the server executes. The agent package gets no tool and no port that acts (ADR 0010).
2. Model output, tool results and customer text are untrusted data (ADR 0008, 0010).
3. Every product query filters by `organizationId`. The reaper's `findStale` is the one recorded exception (ADR 0007).
4. Every session-state write is ordered by the session row lock and writes its event in the same transaction (ADR 0007, 0011).
5. Dependencies point downward and are checked by `pnpm check:boundaries` (ADR 0002, 0003).
6. Packages export source; contracts depend on Zod only; Gate A freezes the public entries of `contracts`, `catalog` and `renderer` (ADR 0002, 0008).
7. Web data is fetched in the browser; no route handlers, Server Actions or backend-for-frontend (ADR 0009).
8. One API process is the supported topology (ADR 0011).

## 3. Layered view

```text
apps/web                             Next.js shell · features/{auth,cases,workspace,approvals,audit,usage,settings} · shared/{api-client,sse,ui,lib}
   │  (types: contracts, catalog; runtime: renderer)
   ▼
packages/renderer ──► packages/catalog ──► packages/contracts          browser-side generative UI runtime
                                                  ▲
apps/api                                          │
   composition root: main.ts · runtime.ts · app.ts
   platform/   config · logging · errors · validation(new) · http · auth · tracing(Phase 7)
   features/   sessions · cases · organizations · policy · datasets · surfaces · events · snapshots · audit
               runs (lifecycle) · run-maintenance(file) · actions(Phase 6) · usage(Phase 7)
   │         │                │
   ▼         ▼                ▼
packages/agent         packages/db           packages/fixtures
 (ports, tools, runner)  (schema, migrations)  (demo data; adapters in apps/api)
```

Dependency directions are unchanged from ADR 0002. The only graph change is the optional `platform/validation` module inside `apps/api` (T-03).

## 4. Proposals

Each proposal states the target, the reason (finding), what is verified about the present, what is proposed, and how it would be proven. IDs are referenced by the roadmap.

### T-01 Make the session lock structural (F-01)

**Today.** Seven call sites outside `sessions` take the lock by hand; `reserveNextSeq` takes it implicitly. The rule is checked by tests of those sites, not by the compiler.

**Target.** `sessions` exposes the only way to obtain a lock token, and writers take the token instead of loose ids.

```ts
// features/sessions (illustrative, not final)
export interface LockedSession {
  readonly tx: Transaction;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly lastSeq: number;
}
sessions.lock(tx, organizationId, sessionId): Promise<LockedSession>;
sessions.inLock(organizationId, sessionId, work: (locked: LockedSession) => Promise<T>): Promise<T>;

events.appendServerEvent(locked, input)       // reserves seq from locked.lastSeq
surfaces.publishSurface(locked, scope, input)
runsRepository.insertRun / transition / insertMessage(locked, …)
actions repository writes (Phase 6)(locked, …)
```

- `LockedSession` is a branded type whose constructor is private to `features/sessions`, so another slice cannot build one without the lock. A forged cast (`as LockedSession`) is caught by a lint rule or a text test, as `reaper.test.ts` does today.
- The token carries the transaction, so a lock taken in one transaction cannot authorize a write in another.
- Callers that already lock keep their behaviour: Postgres row locks are re-entrant within a transaction, so the extra `FOR UPDATE` costs one cheap statement, and the first lock still defines the order.
- No contract, catalog or renderer export changes. This is inside `apps/api`, so Gate A does not apply.

**Proof.** A planted write without a token fails `tsc`. The existing `run-locks.int.test.ts`, `executor-fence.int.test.ts` and `event-stream.int.test.ts` pass unchanged. A mutation check removes the lock inside `lock` and the deadlock tests fail.

### T-02 Split `runs` along its existing seams (F-02, F-03, F-14)

**Today.** `service.ts` (587 lines) holds start, cancel, retry, reaper, shutdown, reads and the executor registry. `executor.ts` (615 lines) holds the driver, phase sequence, hooks, surface calls and ending selection. Eight sibling features are imported.

**Target.** No new folders (CLAUDE.md: a folder appears with its first real file, depth limit 3). Files within `features/runs/`:

| File             | Holds                                                                                                                     | Notes                                                                                                |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `service.ts`     | `RunsService`: `startRun`, `cancelRun`, `retryRun`, `getRun`, `readCurrentRun`, `listMessages`, `readStreamState`.        | The only runs object routes and snapshots receive.                                                   |
| `maintenance.ts` | `RunsMaintenance`: `reapStaleRuns`, `startReaper`, `shutdown`, `activeRunCount`. Later: action and approval expiry hooks. | `main.ts` and `app.ts` receive it. Routes cannot name it. Replaces the text-search test with a type. |
| `registry.ts`    | The active-executor map: `register`, `release`, `holder(run)`, `all()`.                                                   | Shared by service and maintenance.                                                                   |
| `executor.ts`    | Driver: abort controller, timeout, heartbeat, `owned()`, `drive()`.                                                       | Behaviour unchanged.                                                                                 |
| `phases.ts`      | The phase sequence and repair loop (`runPhases`).                                                                         | Takes the executor's state as an argument.                                                           |
| `ending.ts`      | `chooseEnding(state)` and the `Ending` type. Pure.                                                                        | Unit-testable without a database.                                                                    |
| `run-summary.ts` | `RunSummary` derived from a server Zod schema or `Omit` of contracts' `Run`, replacing the hand-written interface.        | Removes the F-14 duplicate for runs.                                                                 |

`RunsService` keeps accepting the same `Pick<…>` dependencies; the number of sibling features it names does not need to fall, because the slice is genuinely the orchestrator. What changes is that the orchestration is readable in pieces and that the reaper is out of reach of routes by type.

**Proof.** Every existing `runs`, `executor-fence`, `run-locks`, `reaper-scope`, `sdk-runs` and `run-routes` test passes unchanged. `reaper.test.ts` is rewritten to assert the narrower type instead of searching text. No behaviour change is claimed, and any change in a test expectation is a stop sign.

### T-03 Keep services below the HTTP layer (F-04)

**Target.** Move `parseInput`, `InputPart`, `decodeCursor` and `encodeCursor` from `platform/http` to a new `platform/validation` module (created with its first real file). `platform/http` keeps `API_PREFIX`, the origin hook, health and `me` routes. Add one boundary rule, `service-no-http-or-auth`: `features/*/service.ts` and `features/*/repository.ts` may not import `platform/http` or `platform/auth`.

Routes still import `platform/auth` (`principalOf`) and `platform/validation`. Services keep throwing `AppError` from `platform/errors`; that coupling is accepted.

**Needs** an owner-approved amendment to ADR 0003, because it adds a tool-enforced rule (CLAUDE.md, authority level 2). The rule and its fixture test change in the same change.

**Proof.** `pnpm check:boundaries` passes; a planted import in a fixture repo fails (`tests/repo/src/boundaries.test.ts` style).

### T-04 Actions and approvals (Phase 6): a bounded, idempotent state machine (F-05, F-06)

This is the one area with no code. The design below is a proposal for an ADR before implementation. It follows PRD 3.9, 8.2 and 8.3 and adds only what a two-phase execution needs.

**Slice.** `apps/api/src/features/actions/` with `routes.ts`, `service.ts`, `registry.ts`, `repository.ts`, `ports.ts`, `mock-executor.ts`, `index.ts`. It owns the `actions` and `approvals` tables (PRD 8.2). The approvals queue routes live here too; split into an `approvals` slice only if the slice outgrows the size of `runs` today.

- `registry.ts`: one entry per action type with a strict args schema, the minimum role, a limit predicate over the active policy limits, a **server-side `describe(args, context)`** that produces the effect summary, and the executor operation. The registry is server code; it never enters the web bundle (PRD 7.5.5; `server-only` is not needed in the API).
- `ports.ts`: `ActionExecutorPort { execute({ actionId, idempotencyKey, type, args }): Promise<ActionResult> }`. **The port must be idempotent on `idempotencyKey`.** The mock executor in `mock-executor.ts` is the MVP adapter, wired in `runtime.ts`. `packages/agent` never sees this port.

**Request path.**

```mermaid
flowchart TD
    A["POST /sessions/:id/actions<br/>surfaceId, elementId, args, idempotencyKey"] --> B["Tx A: lock session (T-01)"]
    B --> C{"Idempotency row exists?"}
    C -->|yes| R1["Return the stored result"]
    C -->|no| D["Load STORED surface element; offered action must match; args must equal stored args"]
    D -->|mismatch or not offered| X["status=denied; audit; action.result event; 403"]
    D --> E["Authorize role (PRD 3.5); evaluate limit against active policy"]
    E -->|role forbidden| X
    E -->|above limit| P["status=pending_approval; insert approval(required_role, expires_at); approval.updated; audit"]
    E -->|within limit| Q["status=executing; audit; commit"]
    Q --> F["Executor.execute(idempotencyKey = actionId) OUTSIDE any transaction"]
    F --> G["Tx B: lock session; compare-and-set executing→executed|failed; append action.result; patch card; audit"]
    P --> H["POST /approvals/:id/decision (approver)"]
    H --> I["Tx: lock session; approval pending and not expired; approver role sufficient; same summary shown"]
    I -->|approve| Q
    I -->|reject| J["status=rejected; reason; audit; approval.updated"]
```

**Rules this design fixes (each needs a test, taken from the PRD acceptance list):**

1. **Source of truth.** The action is decided against the stored surface element, not the request. Request `args` that differ from the stored args are denied (forged, replayed and edited-argument requests, PRD Phase 6 acceptance).
2. **Idempotency.** A unique constraint on `(session_id, idempotency_key)` makes the first insert the winner; a repeat returns the stored result with the same status code. This is decided per command and needs no generic middleware.
3. **No network call under a lock.** The executor runs between two transactions. This keeps the session lock and a pooled connection free during an external call. It is the reason the schema needs an `executing` state, which PRD 8.2 does not list. Adding it is a schema decision for the owner (D-P05).
4. **Recovery.** A sweep in `RunsMaintenance` (or a sibling `actions` maintenance object) finds `executing` rows older than a threshold and re-invokes `execute` with the same key, which is safe because the port is idempotent. It also moves `pending_approval` rows past `expires_at` to `expired`. Each transition writes an audit row and an event.
5. **Summary.** `describe` is computed on the server from stored data, persisted on the action and the approval at request time, and shown to the approver from the stored value, so requester and approver see the same text (PRD 3.9). The web host's `describeAction` calls a read endpoint that derives the summary from the stored surface element, never from client-provided args. The exact route is part of the ADR.
6. **Limits.** The limit is read from the active `policy_versions.limits` at decision time and the version id is recorded in the audit `details`.
7. **Approval queue freshness.** Events are per session (ADR 0011), and an approver is usually not watching the requester's session. The proposal is to poll the queue with TanStack Query (refetch on focus and a short interval while the page is visible) and to use `approval.updated` only to refresh the requester's own card. An organization-level stream is a separate, larger decision (D-P06).
8. **Open PRD question.** The PRD does not say whether a requester may approve their own above-limit request when their role would allow it. The design assumes **no** until the owner confirms (D-P07).

**Agent-routed interactions.** `POST /sessions/:id/interactions` accepts a parsed `Interaction` with `route: 'agent'`, deduplicated by `clientEventId`, rejects a stale `rev` with `409` (the client resyncs from the snapshot), and starts a run through the existing `startRun` with a server-built message that names the surface, element, event and payload, never model-written text. `route: 'action'` goes to the actions slice. `data` stays a plain read. Paged log: `GET /sessions/:id/log` reads `events` by cursor with the same visibility rule as the stream.

**Contract additions** (Gate A, additive only; the list must be approved before code): `ActionRequest`, `ActionResponse`, `ActionStatus`, `Approval`, `ApprovalStatus`, `ApprovalDecisionRequest`, `ListApprovalsQuery`, `ListApprovalsResponse`, `ActionResultPayload`, `ApprovalUpdatedPayload`, new members of `EVENT_PAYLOADS` (`action.result`, `approval.updated`) and of `ErrorCode` (`action_denied` appears in the PRD's example envelope). New union members count as additive only after every consumer is searched for exhaustive handling (ADR 0008, step 4). Known consumers to check: the renderer sequencer's `applyRunEvent` switch, `ACTIVITY_TYPES` in `events/service.ts` (derived from `EVENT_PAYLOADS` keys), `toServerEvent`, the web `classify` and error mapping, and the snapshot `activity` list. `catalog` and `renderer` need no change: `ApprovalCard`, `ActionRef`, `describeAction` and the `action` event route already exist.

### T-05 Web: grow along the existing pattern (Phase 6)

No change of stack. Add, in this order, each at the moment its screen needs it (the ADR 0009 deferred table already names the triggers):

- `shared/ui`: Radix wrappers for Dialog (reject reason), Select (filters, member role), DropdownMenu, Toast. The renderer never imports it (ADR 0008 keeps the duplication on purpose).
- `features/approvals`, `features/audit`, `features/usage`, `features/settings`: each with `components/`, one `queries.ts` with a key factory, and `index.ts`.
- `useMe` over `GET /me`, the first consumer of that route, for role-based navigation (`admin` has no case access, PRD 3.5). Place it in `features/auth`.
- `error.tsx`, `not-found.tsx` and `loading.tsx` per route segment.
- Wire `describeAction` in `use-renderer-host.ts` to the summary read of T-04, and route `agent` and `action` interactions through the new endpoints. Remove the "not available yet" notice.
- Filters and cursors in the URL (`useSearchParams`, parsed with contracts schemas) as the audit's D.4 proposed.

### T-06 First load without a serial waterfall (F-08)

Measure first (M-5): record time to first surface for a seeded case with the e2e harness, and compare with the PRD 9.6 targets once calibrated. If it is over budget, in order of preference:

1. **Additive response field.** `POST /cases/:caseId/session` returns the snapshot as well (`CaseSessionResponse` gains an optional `snapshot`). One round trip, no new route, additive for Gate A, needs owner approval of the export change.
2. **Server prefetch.** The `prefetchQuery` plus `HydrationBoundary` escape hatch ADR 0009 already documents. It adds a Next-to-API hop that carries the cookie, which ADR 0009 rejected as a backend-for-frontend, so it needs a new decision, not just a code change.

Do neither without a measurement.

### T-07 Capacity, topology and operations (F-07, F-11)

- **Pool.** Add `DATABASE_POOL_MAX` (default 10) to `platform/config` and pass it as `maxConnections` in `main.ts`. Log pool wait counts at an interval. Decide any principal cache only after a measurement; any cache must keep revocation within ADR 0011's 15 s window, or amend that ADR.
- **Topology statement.** Record that one API instance is the supported topology, and list the three behaviours that differ with two (stream cap per instance; deploy interrupts only that instance's runs; cross-instance cancel resolves at the executor's next guarded write or heartbeat). Claim multi-instance support only after a two-process test of reaper, cancel and fencing.
- **Retention.** A purge script that runs as the owner role (the application role cannot delete `audit_log`), driven by `organization_settings.retention_days`. Scheduled by the platform, not by the API process (PRD 5.4).

### T-08 Packaging and deployment (F-09, Phase 8)

Targets, taken from ADR 0006, ADR 0004 and `docs/ci-cd.md` (CD readiness design):

- Two images (web, API) and managed PostgreSQL; one origin; `/api/*` to Fastify and `/` to Next.js through a reverse proxy that disables buffering and compression for `text/event-stream`, uses HTTP/1.1 keep-alive upstream, sets read and idle timeouts above 15 s, forwards `Cookie` and `Last-Event-ID`, and sets `X-Forwarded-*` (Fastify `trustProxy`). Choose and test the proxy in a Phase 8 spike; ADR 0006 says this is not yet verified.
- **Migrations as a release step with a built entry.** Add a second `tsup` entry (a migrate command) and ship `packages/db/migrations` beside it. `runMigrations(adminUrl, migrationsFolder)` already accepts the folder, so the bundled entry passes the shipped path explicitly instead of relying on `MIGRATIONS_FOLDER`. `tsx` stays a dev dependency.
- **Expand and contract.** Migrations are roll-forward only (ADR 0007) and the API and web roll separately, so each migration must be compatible with the previous API version for one release. This needs to be recorded as a rule (D-P08).
- `CASELENS_API_ORIGIN` is baked into the Next build for the dev and fallback rewrite (ADR 0006); production traffic bypasses it. Record that the production image does not depend on it.
- A smoke suite against the deployed demo and one tested rollback (PRD Phase 8 acceptance).

### T-09 Gate A handling

Every contracts, catalog or renderer export in this document follows the existing review step (ADR 0008): list first, owner approval, additive only, enum consumers searched, approval recorded in the ADR of the phase. T-04 and T-06 contain the candidate lists. The real list is a deliverable of the `gate-a-review` skill when Phase 6 starts, not of this document.

### T-10 Measure what has never been measured (F-10)

- Run `pnpm agent:smoke` once with a real key (owner action) to record first-attempt surface validity, latency and cost per run against PRD 9.6. This costs one command and removes the largest unknown before Phase 6 builds on the agent's output.
- Make `packages/evals` real in Phase 7 as the PRD describes: labeled cases from `packages/fixtures`, deterministic graders, three repeats, template and restricted-catalog baselines.
- Give the Gate A rule a mechanism: an eval case "fails without" a new component when the same case, run against a catalog with the component removed, scores lower. State that definition in the ADR that approves the first catalog addition.

### T-11 Observability (Phase 7)

`platform/tracing` provides a small `RunTracer` interface injected through `RunEnv`, with spans for run, phase, tool call (the `AgentHooks` boundary), validation and action decision. `packages/agent` stays free of OpenTelemetry imports; whether and how the AI SDK's own telemetry is passed through `AgentRunner` options is decided after reading the installed `ai` 7.0.183 documentation in the Phase 7 spike. Structured logs already carry request, run and organization ids.

### T-12 Security hardening that touches architecture (Phase 7)

Listed so their placement is decided once: CSRF token (a header set from the session, checked in the `onRequest` hook beside the origin check); rate limits (sign-in, stream opens, run starts) as a Fastify hook in `platform/http`; CSP set where the production proxy or `next.config.ts` can set it (whether Next 16 needs `unsafe-inline` for its own scripts is **not verified**); daily run cap, spend ceiling and kill switch as checks inside `startRun` reading `organization_settings`; the dev gallery guard stays as is. The threat-model review is a Phase 7 deliverable and is not pre-empted here.

## 5. Considered and not recommended now

| Option                                   | Why not now                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Row-level security in PostgreSQL         | Most repository calls run on the pool outside a transaction, so RLS would need `SET LOCAL` around every call and a wrapper for each. Cost is high, and the isolation suite plus composite FKs already cover the known cases. Revisit in the Phase 7 threat-model review. |
| A job queue or broker                    | PRD 5.4: only if runs must outlive deploys or a connector needs retries. T-04's recovery sweep covers the MVP.                                                                                                                                                           |
| Splitting the API into services          | One team, one database, no scaling pressure measured; the slice boundaries are already enforced.                                                                                                                                                                         |
| Server-side data fetching in Next.js     | Rejected in ADR 0009; T-06 keeps the documented escape hatch behind a measurement.                                                                                                                                                                                       |
| A DI container                           | Manual wiring in `runtime.ts` (108 lines) is typed and readable.                                                                                                                                                                                                         |
| Moving the sequencer out of the renderer | PRD 7.1 puts session logic in the renderer; ADR 0012 records it; Gate A freezes the export. No second consumer exists.                                                                                                                                                   |
| Replacing Axios in the web client        | Owner decision (ADR 0009 amendment). Cost evidence is in the assessment (F-12); see D-P03 if the owner wants to revisit.                                                                                                                                                 |
| Org-level SSE stream for approvals       | Larger than the problem; T-04 rule 7 polls first.                                                                                                                                                                                                                        |

## 6. Resulting repository shape (changes only)

```text
apps/api/src/
  platform/validation/            new (T-03): parseInput, cursors
  platform/tracing/               Phase 7 (README-only today)
  features/runs/                  service · maintenance · registry · executor · phases · ending · run-summary · repository · routes
  features/actions/               Phase 6 (README-only today): routes · service · registry · repository · ports · mock-executor
  features/usage/                 Phase 7 (README-only today)
apps/web/src/
  features/{approvals,audit,usage,settings}/   Phase 6 (README-only today)
  shared/ui/                      Phase 6 (README-only today)
packages/contracts/               additive exports only, after Gate A approval
packages/db/                      migrations for actions, approvals (and the `executing` status if approved)
packages/evals/                   Phase 7
```

Every new folder above exists today as a README-only folder (ADR 0001 amendment) or is created with its first real file. The three-folder depth limit holds.
