# ADR 0011 — SSE gateway and run routes

- Status: Accepted (Phase 5, 2026-12-02). Implements spec sections 5.2, 5.3 and 8.3–8.4 for runs. Builds on [ADR 0006](0006-sse-same-origin.md), [ADR 0008](0008-generative-ui-runtime.md) and [ADR 0010](0010-agent-integration.md). The browser side (sequencer, `EventSource`, pages) is Phase 5B and has its own record, ADR 0012. Amended 2026-12-02: executor fencing.

## Context

Phase 4 left runs as services. Phase 5 lets the browser start, watch, cancel and retry a run. It delivers the "proposes" half of the product; approval and execution are Phase 6.

## Scope

The PRD's Phase 5 also lists a paged log endpoint (`GET /sessions/:id/log`) and `agent`-routed interactions (`POST /sessions/:id/interactions`). **Both move to Phase 6** by the owner's decision. The snapshot endpoint is in, because first load and resync depend on it. Retry stays limited to `interrupted` runs, as the Phase 4 state machine has it; the PRD also names failed runs, and after a failure the user starts a new run instead.

## Routes

All under `/api/v1`, with the session cookie and case visibility by role. A session or run that is foreign, hidden or missing gives the same `404`.

| Route                         | Result                                                                                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `POST /cases/:caseId/session` | `200 { session }`; creates the case's session on first use                                                                      |
| `GET /sessions/:id/snapshot`  | `200 { seq, session, surface, messages, run, activity }`, read in one repeatable-read transaction                               |
| `POST /sessions/:id/messages` | `202 { run, messageId, duplicate: false }`; `200` with `duplicate: true` for a repeated `clientMsgId`; `409` if a run is active |
| `GET /sessions/:id/events`    | the stream below                                                                                                                |
| `POST /runs/:id/cancel`       | `200 { run }`; `409` unless the run ended `cancelled`                                                                           |
| `POST /runs/:id/retry`        | `202 { run }`; `409` unless the run was `interrupted`                                                                           |

The browser's `Run` shape leaves out the model, budgets, token counts and cost.

## The stream

### Frames and headers

`id:` is the event `seq`, `event:` the event type and `data:` the JSON `ServerEvent` (`{ type, payload }`), validated again on the way out. The stream opens with `retry: 1000` and writes a `: keepalive` comment every 15 s. Headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`, `Connection: keep-alive`, plus the request id.

15 s is within ADR 0006's limit and matters in a concrete way: measured on Next 16.4.6, the `/api` rewrite under `next start` **cuts a silent upstream after 30 s**.

### Resume and stop

The cursor is `Last-Event-ID`, else `?after`, else 0. Each is validated when present (a non-negative decimal that fits `int4`); a bad value is `400` even if the other one would win.

| Condition, checked in this order                      | Response                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| Not signed in                                         | `401`                                                             |
| Malformed session id, `after` or `Last-Event-ID`      | `400`                                                             |
| Session missing, foreign, or case not visible         | `404`                                                             |
| Admin, own organization                               | `403`                                                             |
| Four streams already open for this user               | `429 too_many_requests`                                           |
| Session closed                                        | `204`                                                             |
| Cursor beyond `last_seq` (nothing can resume from it) | `204`                                                             |
| Cursor equals `last_seq` and no run is active         | `204`                                                             |
| Events pending, no active run                         | stream: replay, then end                                          |
| Active run                                            | stream: replay, follow, end once no run is active and all is sent |
| Server shutting down                                  | `503`                                                             |

A `204` stops an `EventSource` from reconnecting. "No active run" is the stop condition, not "terminal run": a successful run ends in `awaiting_user`, and an `interrupted` run can be retried later.

### Replay and follow

A2 of the audit: `seq` is assigned under a row lock on the session and committed with the event, so within a session **commit order equals `seq` order**. A later event can never be visible before an earlier one.

The stream therefore buffers nothing. It registers for wake-ups first, then runs one loop that reads `seq > cursor` in batches of 20. A wake-up only marks the stream dirty, so there is nothing to deduplicate and no buffer to overflow. Before ending, the loop reads `last_seq` and the active run in one statement, and reads again if the log has moved.

### Wake-ups

`appendEvent` calls `pg_notify` inside the writer's transaction, so PostgreSQL delivers the notice only after commit. The payload is `{ sessionId, seq }` and nothing else. The API listens on one dedicated connection outside the pool, reconnects with exponential backoff (200 ms to 5 s) and wakes every stream after each successful `LISTEN`. Each keepalive tick also wakes its stream, so a lost notice delays an event by at most 15 s.

### Limits and failure

- **Slow viewer:** the next event is not written until the socket drains; after 30 s the connection is destroyed. At most one batch is held per stream.
- **Concurrency:** four streams per user and organization. A browser opens at most six HTTP/1.1 connections per origin, and six open streams were measured to queue every further request.
- **Re-authorization:** at each keepalive the stream resolves the principal again and rechecks case visibility. A sign-out, removed membership or reassigned case ends it. **Until the next tick (at most 15 s) a revoked viewer still receives events.**
- **Damaged log:** a stored row that no longer matches `ServerEvent`, or a log that ends before `last_seq`, ends the stream with an error line. The client resynchronizes from the snapshot.
- **Logging:** one line on open and one on close, with session id, run id, resume point, last `seq` and close reason. Never a payload.

### Shutdown

An open stream keeps `app.close()` pending (measured), and the old `runs` hook ran only after it. Both now happen in a `preClose` hook, in order: refuse new streams and runs; interrupt active runs (60 % of `SHUTDOWN_TIMEOUT_MS`); send each stream what the log still holds and end it (20 %). Responses sent while draining carry `Connection: close`.

## Session lock order

Two simultaneous `startRun` calls on one session deadlocked in every trial (`40P01`, 12 of 12), because the message insert took a key-share lock on the session before the event writer asked for the exclusive one. **Every transaction that writes session state now locks the session row first** (`sessions.lockSession`), the same lock `reserveNextSeq` takes: start, retry, cancel, the reaper, the executor's phase and finish writes, and surface publish and patch. Each pairing has a test that forces the interleaving.

## Executor fencing

Added 2026-12-02. Until then only the phase, finishing and heartbeat writes were guarded, and only by status: a probe with a heartbeat that never fired showed an executor appending tool events after the reaper had marked its run `interrupted`, and, after a retry, driving the retried run to `awaiting_user`.

- `runs.attempt` (migration `0002`, `integer not null default 1`) counts the attempts of a run. A retry increments it in the transaction that revives the run.
- **Every executor write** (phase changes, tool events and `tool_executions`, text, datasets, surface publish and patch, finishing) goes through one function: in the writing transaction it takes the session lock, then requires the run to be active **and** at the executor's attempt. The reaper, retry and cancel take the same lock, so a write that passes commits while the run is still held. The heartbeat is a single `UPDATE` with the same condition.
- A write that fails the check is dropped, logged once (`late write dropped: this executor no longer holds the run`), and the executor aborts without writing anything further.
- The reaper also aborts the executor in its own process as soon as it has marked the run, and unregisters it. A superseded executor that returns late cannot unregister its successor, and `cancelRun` uses a local executor only if it holds the run's current attempt.
- The `validating` phase change and the surface write now share one transaction, so there is no gap between the check and the surface.

## Origin check

Mutating methods on authenticated `/api/v1` routes answer `403` when an `Origin` header differs from `APP_BASE_URL` (read through `platform/config`). **A request without an `Origin` header is allowed:** browsers send one on every cross-origin `POST`, so its absence means a non-browser client, which holds no ambient cookie to abuse. `SameSite=Lax` remains in place. A CSRF token is still Phase 7.

## Fake runner settings

`AGENT_FAKE_SCENARIOS` (`<caseExternalRef>=<scenario>,…`) and `AGENT_FAKE_STEP_DELAY_MS` let tests drive the real API into slow or stalled runs. Configuration fails when either is set with `NODE_ENV=production`.

## Gate A: additive exports approved

Approved by the owner on 2026-12-02 under the review step in [ADR 0008](0008-generative-ui-runtime.md#additive-exports-review-step).

- **`@caselens/contracts`, added now:** `Session`, `SessionParams`, `CaseSessionResponse`, `SessionSnapshot`, `SequencedEvent`, `EventSeq`, `EventStreamQuery`, `Message`, `Run`, `RunParams`, `RunResponse`, `StartRunRequest`, `StartRunResponse`, and the `ErrorCode` member `too_many_requests`.
- **`@caselens/renderer`, approved for 5B:** `createSessionSequencer`, `SessionSequencer`, `SessionState`, `EventSourceLike`, `SequencerProblem`.
- **`@caselens/catalog`:** nothing. No JSON Schema snapshot changes.

The new `ErrorCode` member was checked against every consumer: `AppError`, the status map and `envelope` in the API's `platform/errors`, `ApiError` in the web client, and the `ErrorEnvelope` schema. None switches over the codes or maps them exhaustively.

## Single process

The API is one process (PRD 5). The stream cap, run cancellation, the run executors and shutdown are in memory. `LISTEN`/`NOTIFY` would reach several instances, but with more than one: the cap becomes per instance; cancelling a run owned by another instance only writes the database, and its executor stops at its next guarded write or heartbeat; and a deploy interrupts only its own runs. Scaling out is a Phase 8 concern. There is no broker.

## Known limitations

- Nothing closes a session yet, so the closed-session `204` is reachable only by changing the database.
- The snapshot returns the newest 200 messages and the newest 500 activity events.

## Amendment (2026-12-03): lock-first helper and requests without `Origin`

- `sessions.inLockedTransaction` will open every session-writing transaction and lock first, with a text test against other `.transaction(` calls in features ([roadmap](../architecture/architecture-migration-roadmap.md), M-2). Until then _Session lock order_ is applied by hand.
- Before actions ship, a mutating `/api` request without an `Origin` header is rejected, replacing "A request without an `Origin` header is allowed" (roadmap, M-13). `SameSite=Lax` stays; the CSRF token stays in Phase 7.

## Status note (2026-12-04)

- `sessions.inLockedTransaction` now opens every session-writing transaction and takes the lock first.
- A text test (`apps/api/src/features/sessions/lock.test.ts`) keeps feature transactions inside it.
- A mutating `/api` request without an `Origin` header, the auth mount included, is now rejected with `403` (M-13, `532639b`). This supersedes "A request without an `Origin` header is allowed" under _Origin check_ and "Before actions ship" in the amendment above.

## Amendment (2026-12-10): order lock for refunds

The owner approved this on 2026-12-10 with slice S3 ([ADR 0013 amendment](0013-actions-and-approvals.md#amendment-2026-12-10-slice-s3-built-executor-outcomes-and-what-is-enforced)).

- **What it serializes.** Two cases can name one order, so the session lock does not serialize refunds on that order. A refund request therefore takes a transaction-scoped advisory lock: `pg_advisory_xact_lock(hashtext(organization), hashtext(order))`.
- **Lock order.** It is taken **after** the session lock, inside the first action transaction (`sessions.inLockedTransaction`). That transaction then reads the order's committed refund sum, decides and writes the row.
- **No deadlock.** No transaction takes a session lock while holding an order lock. The second action transaction takes only the session lock.
- **Hash collisions** only make unrelated orders wait for each other.
- **Test.** `actions.int.test.ts` sends two refunds on one order from two sessions at the same time, and only one passes the cumulative limit. With the lock removed, both executed.

## Amendment (2026-12-22): CSRF token and the organization lock

Decided by the owner with [ADR 0014](0014-phase-7-security-observability.md) (D1, D9). Nothing here is built yet.

### CSRF token

- The hook under _Origin check_ also checks a signed double-submit token on every mutating `/api` request that carries a session: an `x-csrf-token` header that must match the token cookie and verify against the session. A missing, wrong or another session's token answers `403`, and nothing is stored. Sign-in has no session and keeps the `Origin` check alone.
- The `Origin` rule of the status note of 2026-12-04 stays; the token is added to it. "A CSRF token is still Phase 7" and "the CSRF token stays in Phase 7" above are planned to end with slice P7-S3.
- Cookie name, key derivation and the constant-time comparison: ADR 0014 D1.

### Organization lock for run caps

- **What it serializes.** The daily run cap and the monthly spend ceiling count across every session of an organization, so the session lock does not serialize them: two sessions could both pass the cap. A transaction that starts a run therefore takes a transaction-scoped advisory lock on the organization, then counts and starts the run.
- **Lock order.** Session lock first, then the organization lock, both in the same `sessions.inLockedTransaction` transaction. No transaction takes a session lock while holding an organization lock.
- **With the order lock.** Run starts take no order lock, and action requests take no organization lock. A future transaction that needs both takes session, then organization, then order.
- **Cost.** Run starts of one organization wait for each other during the check only.
- **Overshoot.** The spend ceiling is checked when a run starts, so runs already running can pass it, each by at most its per-run limits.

## Status note (2026-12-23): the audit dedupe lock (P7-S5)

[ADR 0013](0013-actions-and-approvals.md#status-note-2026-12-23-p7-s5-repeated-denials-appendonce-and-refusals) made `appendOnce` take a transaction-scoped advisory lock on its dedupe key. The lock order grows by one:

- **Order.** Session lock, then the organization lock (when it is built, P7-S3's run caps), then the order lock, then the audit dedupe lock. The dedupe lock is always last: `appendOnce` takes no other lock while holding it, and it is released only when the outermost transaction ends.
- **Key space.** The order lock uses the two-`int4` form, `pg_advisory_xact_lock(hashtext(org), hashtext(order))`; the dedupe lock uses the single-`bigint` form, `pg_advisory_xact_lock(hashtextextended(key, 0))`. PostgreSQL keeps the two forms apart, so a dedupe key never waits on an order lock. A hash collision between two dedupe keys only makes them wait for each other.
- **Inside a transaction.** Called with a caller's transaction, it runs in a savepoint of it, so the lock is held until the caller commits; called alone, it opens its own.
- **Test.** `lock.test.ts` lists `audit/service.ts` as the one more file allowed to call `.transaction(`, beside the four it listed; `audit.int.test.ts` holds a key in an open transaction and shows that the same key waits and another does not.

## Status note (2026-12-23): the CSRF token is built (P7-S3)

The CSRF part of the [amendment of 2026-12-22](#amendment-2026-12-22-csrf-token-and-the-organization-lock) is built; "A CSRF token is still Phase 7" and "the CSRF token stays in Phase 7" have ended. The organization lock for run caps is still P7-S6's.

- The `Origin` rule of the [status note of 2026-12-04](#status-note-2026-12-04) is unchanged, with its tests. The token is a second check after it: a mutating `/api` request that carries a session must send `x-csrf-token` equal to the token cookie and valid for that session, or it gets `403` and nothing is stored. Sign-in keeps the `Origin` check alone; a request without a session still gets `401`.
- The amendment put the token in "the hook under _Origin check_". It has its own hook instead, right after `authenticate`, because the `Origin` hook runs before the session is known. Order, the answers at each stage and what the token adds and does not: [ADR 0014 status note](0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s3-built-d1).

## Status note (2026-12-24): the organization lock is built (P7-S6)

The organization lock of the [amendment of 2026-12-22](#amendment-2026-12-22-csrf-token-and-the-organization-lock) is built as written; "The organization lock for run caps is still P7-S6's" has ended. Caps, answers and overshoot: [ADR 0014 status note](0014-phase-7-security-observability.md#status-note-2026-12-24-p7-s6-built-d9).

- **Where.** Every transaction that starts a run, from a message, an interaction or a retry, takes `pg_advisory_xact_lock(hashtextextended('run starts ' || organizationId, 0))` inside `sessions.inLockedTransaction`, after the session lock, then reads the caps, the day's count and the month's spend. A replay of a message or an interaction is found before the lock and takes none.
- **Order.** Session, organization, order, audit dedupe, as the status note of 2026-12-23 lists. Run starts take no order lock and action requests and approval decisions take no organization lock (`run-caps.int.test.ts` holds the lock in a run start and shows both finish while a second run start waits).
- **Key space.** The single-`bigint` form, like the dedupe lock. A dedupe key is a JSON text and never equals `run starts …`; a hash collision only makes the two wait for each other.
- **Test.** With the lock removed, the test that holds one run start at its last daily place and sends a second fails (both start).

## Status note (2026-12-24): the origin of a view in the event payload (M9b, GA-1)

- **Payload.** `surface.snapshot` carries an optional `origin` ([ADR 0008, GA-1](0008-generative-ui-runtime.md)). New events store it. The stream (`listAfter`) and the log (`readLog`) fill in the derived origin of a snapshot stored without one before they parse it, so the live stream, the log and the session snapshot's `surfaceOrigin` agree for the same event. The stored row is not changed.
- **Locks.** A publish and a patch already hold the session lock; the patch check reads the latest `surface.snapshot` inside that transaction, so it sees the view it is about to patch. No new lock.
- **Release rule.** The web that reads `origin` goes out before or with the API that writes it, and the API is not rolled back past the first stored `origin`: an older web resyncs once per such event and rejects a log page that holds one, and an older API drops the event from the log and closes its stream `invalid_event` (measured in M9, Q6). There is no deployed environment yet.
- **Web.** The renderer is unchanged. The web wraps the surface store it gives the sequencer: a new view sets the origin to `unknown` before it is shown, and the server's origin follows when the event or snapshot that brought it is applied. So "Ready for you to review" never shows over a template, whichever of the run status and the view arrives first.

## Status note (2026-12-26): what the agent received, in the event payload (M13b, A-1)

- **Payload.** `tool.finished` carries an optional `previewRows` and an optional `cutColumns` ([ADR 0008, A-1](0008-generative-ui-runtime.md#amendment-2026-12-26-gate-a-a-1-what-a-lookup-shows-the-agent-ui-milestone-m13b)). They hold a count and column names, never the text of a cell. Nothing is derived for older events and no stored row changes: for an event without `previewRows` the web says what was true then, "The agent saw the first 5".
- **Release rule.** The same as for `origin` in the note of 2026-12-24, because the payload is strict: the web that reads the fields goes out before or with the API that writes them, and the API is not rolled back past the first stored `previewRows`. There is no deployed environment yet.

## Status note (2026-12-27): a view with a new component or prop (GA-4, GA-5)

- **Release rule.** The web that knows `WeekdayCount` and `Timeline.orderDatasetId` ([ADR 0008](0008-generative-ui-runtime.md#amendment-2026-12-27-gate-a-ga-4-and-ga-5-the-weekday-count-and-the-late-period)) goes out before or with the API whose agent writes them. The other order costs no case: an older web shows a note in place of these two parts and keeps the rest.
- **Rolling the API back is possible here,** unlike for `origin` and `previewRows`, because the payload of an event holds a view by its envelope and not by the catalogue. Measured with the API of before this change on a case with a new view: the snapshot, the log and the rows of the order answer `200`, and the next run publishes a view of its own. Until then that API refuses a patch of the stored view, with the issues `unknown_component` and `unrecognized_keys`, and changes nothing. There is no deployed environment yet.

## Status note (2026-12-27): the earlier refunds on an approval (M14)

- **Release rule.** The web that reads `ApprovalItem.earlierRefunds` ([ADR 0008](0008-generative-ui-runtime.md#amendment-2026-12-27-gate-a-the-earlier-refunds-on-an-approval-ui-milestone-m14)) goes out before or with the API that sends it. Against an older API the page leaves the sentence out and never says that there was no earlier refund.
- **The other order and a rollback break nothing,** because an approval item is not a strict object: an older web drops the field. It is a response and not a stored event, so nothing stays behind. This follows from the schema and was not measured with an older build. There is no deployed environment yet.

## Status note (2026-12-27): the person's own name on /me (M15)

- **Release rule.** The web and the API can go out in either order, and either can be rolled back alone, because `MeResponse` ([ADR 0008](0008-generative-ui-runtime.md#amendment-2026-12-27-gate-a-the-persons-own-name-ui-milestone-m15)) is not a strict object and the field is optional: an older web drops the name, and a newer web shows the role alone when no name comes. Both directions are tested on the schema (`packages/contracts/src/platform.test.ts`), not with an older build.
- **If `MeResponse` ever becomes strict,** the web that knows a new field has to go out before or with the API that sends it, as for the event payloads above. There is no deployed environment yet.

## Status note (2027-01-01): what a run start reads under the organization lock (P7-S7a)

- **Order unchanged:** session, organization, order, audit dedupe. No new lock.
- **What changed:** under the organization lock a run start now also reads the organization's active runs and counts each with its worst case ([ADR 0014 amendment](0014-phase-7-security-observability.md#amendment-2027-01-01-active-runs-reserve-their-worst-case-and-input-has-a-budget-d9-b70-b72)). The new run is inserted before the lock is released, so the next start sees its reservation.
- **A run that ends takes only its session lock.** A start that overlaps it reads the run either as active or as ended, in one statement. In the worst case the start is refused a moment before the place is free.

## Status note (2027-01-02): stream lines, the feed in readiness, and sweeps at shutdown (P7-S7b)

- **Stream lines.** The closing line also has `durationMs`. Both lines carry the fields of their request ([ADR 0014 note](0014-phase-7-security-observability.md#status-note-2027-01-02-p7-s7b-built-d6-s1-b60-b61-b126)). An open stream has no `request completed` line.
- **The listener** reports how long it has been down (`downMs`). `/readyz` answers `503` after more than 15 seconds. Streams behave as before: they reconnect to the log and lose no event.
- **Shutdown.** The reaper and the approval expiry sweep finish the pass they are in before the database pool closes; the order of _Shutdown_ above is unchanged.
