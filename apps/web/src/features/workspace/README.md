# Web feature: workspace

The investigation workspace: run controls, live activity and the agent-built case view ([ADR 0012](../../../../../docs/adr/0012-browser-session-stream.md)).

- `session-stream.ts` — the connection state machine (no React): open, close, backoff, resync from the snapshot.
- `use-session-stream.ts` — binds it, the renderer's sequencer and surface store, and the snapshot query to React.
- `use-renderer-host.ts` — dataset pages, policy clauses and the not-yet-available actions.
- `queries.ts` — query keys, the session and snapshot queries and the command mutations.
- `components/` — the case workspace, run controls and run activity.
- `fake-event-source.ts` — the test double for `EventSource`.

The model never emits React or HTML: only validated catalog data reaches the renderer.
