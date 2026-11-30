# Feature slice: events

`appendEvent(tx, { organizationId, sessionId, runId?, type, payload })` writes one event with a gap-free per-session `seq` inside the caller's transaction (via `sessions.reserveNextSeq`). `type` is a non-empty string and `payload` a JSON object until the Phase 3/5 event schemas exist. The SSE stream and `Last-Event-ID` resume arrive in Phase 5.
