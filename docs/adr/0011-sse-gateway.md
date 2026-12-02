# ADR 0011 — SSE gateway and run routes

- Status: Accepted (Phase 5, 2026-12-02). Implements spec sections 5.2, 5.3 and 8.3–8.4 for runs. Builds on [ADR 0006](0006-sse-same-origin.md), [ADR 0008](0008-generative-ui-runtime.md) and [ADR 0010](0010-agent-integration.md). The browser side (sequencer, `EventSource`, pages) is Phase 5B and is added to this ADR when it is built.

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

- **A stalled but living executor can still write (Phase 7).** Executor writes are only partly guarded by run status. Phase changes, finishing and the heartbeat require an active status; `tool.started`, `tool.finished`, `text.delta`, `tool_executions`, datasets and surface writes do not, and no guard identifies the attempt. Probed on 2026-12-02 with a heartbeat that never fires: after the reaper marked a run `interrupted`, the old executor kept appending tool events; after a retry, it **drove the retried run to `awaiting_user`**. It needs a process that is alive but misses its heartbeat for `RUN_STALE_AFTER_MS`. A fix needs an attempt number checked on every write.
- Nothing closes a session yet, so the closed-session `204` is reachable only by changing the database.
- The snapshot returns the newest 200 messages and the newest 500 activity events.

## Decisions recorded for 5B

A minimal sign-in page (through `shared/api-client` and `/api/v1/auth/*`, with no Better Auth client in the web app) and a plain case list; the client closes its stream when a run settles, with the `204` as the server's safety net; first load comes from the snapshot; the Playwright suite restarts the API to produce an interrupted run, without loosening production reaper thresholds; `user-event` is added to the web app's dev dependencies and `msw` is not.
