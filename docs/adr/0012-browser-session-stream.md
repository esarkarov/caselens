# ADR 0012 — Browser sequencer and session stream

- Status: Accepted (Phase 5B, 2026-12-02). The browser half of [ADR 0011](0011-sse-gateway.md). Builds on [ADR 0008](0008-generative-ui-runtime.md) and [ADR 0009](0009-frontend-stack.md).

## Context

The gateway sends an ordered, resumable log. The browser has to apply it exactly once and in order, recover from everything a connection can do, and stop when there is nothing left. Native `EventSource` does only part of that: **it closes for good on any answer that is not a stream**, which includes the `500` the `/api` rewrite returns while the API restarts.

## Who does what

| Part                                             | Holds                                                       | Never holds        |
| ------------------------------------------------ | ----------------------------------------------------------- | ------------------ |
| `@caselens/renderer`, `createSessionSequencer`   | applying events to the surface store and the run state      | networking, timers |
| `apps/web/src/shared/sse`                        | the only `new EventSource`                                  | session logic      |
| `apps/web/src/features/workspace/session-stream` | the connection: opening, closing, backoff, resync; no React | applying events    |
| `.../use-session-stream`                         | binding both to React and to the snapshot query             |                    |

The renderer additions are the Gate A exports approved in ADR 0011: `createSessionSequencer`, `SessionSequencer`, `SessionState`, `EventSourceLike` and `SequencerProblem`.

## Sequencer contract

Events apply only in order. `seq <= lastSeq` is a repeat and is ignored. A skipped `seq`, data that fails `ServerEvent` (or whose type differs from the event name), and a surface patch that does not fit the current revision are **problems**: the sequencer detaches from that source and tells the host, which rebuilds from a snapshot. `reset(snapshot)` adopts the surface, the run row (the authority for status) and the run's activity.

## Connection rules

- **First load** comes from the snapshot. A stream opens only if a run is active, with `?after=<snapshot.seq>`.
- **A settling event** (`run.finished`, `run.error`, `run.cancelled`) closes the stream in the browser at once. The server's `204` is the safety net for a reconnect that has nothing to resume. The snapshot is then read again, which refreshes the messages; if the log already holds more, the stream follows on.
- **Browser reconnecting** (`error` with `readyState` `CONNECTING`): the browser resumes with `Last-Event-ID`. Three reconnects without a single new event force a resync from the snapshot; this is how a stored event that fails the contract is skipped.
- **Browser gave up** (`readyState` `CLOSED`): the snapshot decides. `401` means signed out; `403` or `404` unavailable; nothing pending means closed; anything else reconnects with `?after=<lastSeq>`, backing off from 0.5 s to 10 s. This replaces the `/me` probe ADR 0009 proposed, since the snapshot answers the same question and also says what is left.
- **After a command** (start, cancel, retry) an idle stream looks at the snapshot and follows what it finds. A newer snapshot from any other refetch, such as on window focus, does the same.
- **Unmount** closes the source, removes its listeners and clears the timers. A second mount (React StrictMode) holds exactly one open source.

## Screens

By the owner's decision, Phase 5 adds just enough to reach a run: `/sign-in` (posting to `/api/v1/auth/sign-in/email` through `shared/api-client`; the web app has no Better Auth client), a plain `/cases` list and the workspace at `/cases/[caseId]`. There is no sign-out screen yet. The case queue with filters is Phase 6.

| Run state                          | Offered                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------- |
| none, `awaiting_user`, `cancelled` | Investigate                                                                             |
| active                             | Cancel run                                                                              |
| `interrupted`                      | Retry run, Cancel run, Investigate                                                      |
| `failed`                           | the error message and Investigate; a `surface_invalid` run also shows the fallback view |

A question resent after a failed request keeps its `clientMsgId`, so it starts at most one run.

The renderer host loads dataset pages and policy clauses through existing routes (a clause is searched in the active version first). `describeAction` returns `null`, so approval stays disabled. `agent` and `action` events show "not available yet": interactions and actions are Phase 6.

## End-to-end tests

The run tests use a production build of the web app:

```
Chromium → next start :3100 → test proxy :4101 → API (built main.js) :4100 → PostgreSQL, database caselens_e2e
```

`tests/e2e/src/harness` resets that database, runs the API and records, holds and cuts event streams; it forces a drop by destroying the stream's socket while holding the reconnect back, and produces an interrupted run by killing the API and starting it again. Each test has its own seeded case, with fake-runner scenarios chosen by case reference. **Only this test instance** runs with a 1 s heartbeat, a 4 s stale threshold and a 1 s reaper; no default and no limit in the product changed. The smoke and gallery tests still use `next dev`, because the gallery exists only there.

## Amendment (2026-12-25): the development gallery is removed

The owner does not use it, so only the smoke tests run on `next dev` now.

## Status note (2026-12-25): no silent loss of updates (UI milestone M12b)

**By the owner, through the M12b prompt.** Since M12a the end of a stream with no active run is not reported as trouble. Two windows remained in which the page could miss updates and say nothing, and the words could flicker. The connection rules above stand; this adds to them.

- **After a command that starts a run.** From the moment the server accepts it until the run's first event, a run counts as active, so a stream that breaks in between is reported as "Updates paused. What you see may be out of date."
- **A snapshot that never answers.** The stream's own snapshot read ends after 10 seconds and then counts as a failed read: the words show and the retries go on with the same backoff. No other request has a new limit.
- **No flicker.** Once shown, the words stay until an event or a complete snapshot has arrived. An opened connection alone does not remove them; because a quiet run sends no event, a connection that has held for one second reads a snapshot, and the words go if it holds nothing the page has not applied.
- **Enforcement.** `session-stream.test.ts`, `use-session-stream.test.tsx`, `record-and-activity.test.tsx`, and "a connection that drops between the question and the first event is said" in `tests/e2e/src/decisions.workspace.spec.ts`.
