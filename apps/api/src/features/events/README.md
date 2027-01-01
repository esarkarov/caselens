# Feature slice: events

The ordered per-session event log and the server-sent event stream ([ADR 0011](../../../../../docs/adr/0011-sse-gateway.md)).

- `service.ts` — `appendEvent(tx, …)` and `appendServerEvent(tx, …)` write one event with a gap-free per-session `seq` inside the caller's transaction (via `sessions.reserveNextSeq`) and publish a notice that PostgreSQL delivers on commit. Also the organization-scoped reads, and `readLog`: one page of the log for a reader who can see the case. It leaves out a stored row that is no longer a valid event.
- `feed.ts` — the notice (`{ sessionId, seq }`) and the database listener that receives it. `downMs` says how long it has not been listening; `/readyz` reads it.
- `gateway.ts` — admission: the per-user stream cap, the `204` stop conditions, fan-out of wake-ups and shutdown. A stream over the cap is `429` with `Retry-After` equal to the keepalive interval, when a dead connection frees its slot.
- `stream.ts` — one open response: replay and follow from a cursor, keepalive, backpressure, re-authorization and the open and close log lines.
- `routes.ts` — `GET /sessions/:id/events` and `GET /sessions/:id/log`; a successful log read writes one `sensitive read` line.
- `surface-origin.ts` (UI milestone M9b) — who made a view. `deriveSurfaceOrigin` is the one rule for a `surface.snapshot` stored without `origin` (model off: `template_model_off`; last view of a run that failed `surface_invalid`: `template_view_failed`; another view of a run: `agent`; no run: `unknown`). `withSurfaceOrigins` fills it in for the stream (`listAfter`) and the log, and `currentSurfaceOrigin` gives the origin of the view stored now, for the session snapshot and the patch check. A stored origin is never replaced, and the stored row is not changed ([ADR 0008 amendment](../../../../../docs/adr/0008-generative-ui-runtime.md#amendment-2026-12-24-gate-a-ga-1-the-origin-of-a-case-view-ui-milestone-m9b)).
