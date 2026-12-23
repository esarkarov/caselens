# Feature slice: events

The ordered per-session event log and the server-sent event stream ([ADR 0011](../../../../../docs/adr/0011-sse-gateway.md)).

- `service.ts` — `appendEvent(tx, …)` and `appendServerEvent(tx, …)` write one event with a gap-free per-session `seq` inside the caller's transaction (via `sessions.reserveNextSeq`) and publish a notice that PostgreSQL delivers on commit. Also the organization-scoped reads, and `readLog`: one page of the log for a reader who can see the case. It leaves out a stored row that is no longer a valid event.
- `feed.ts` — the notice (`{ sessionId, seq }`) and the database listener that receives it.
- `gateway.ts` — admission: the per-user stream cap, the `204` stop conditions, fan-out of wake-ups and shutdown. A stream over the cap is `429` with `Retry-After` equal to the keepalive interval, when a dead connection frees its slot.
- `stream.ts` — one open response: replay and follow from a cursor, keepalive, backpressure, re-authorization and the open and close log lines.
- `routes.ts` — `GET /sessions/:id/events` and `GET /sessions/:id/log`; a successful log read writes one `sensitive read` line.
