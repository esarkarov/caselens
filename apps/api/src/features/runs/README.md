# Feature slice: runs

The run orchestrator (spec 4.3, 5.2, 9.4). One run is one agent investigation of a session.

- `service.ts` — `startRun`, `cancelRun`, `retryRun`, `reapStaleRuns`, `startReaper`, `shutdown`. At most one active run per session (partial unique index `runs_one_active_per_session_uq`, surfaced as `409 conflict`). Messages are idempotent by `clientMsgId`.
- `executor.ts` — drives one run attempt: the phase machine (`queued → gathering → analyzing → composing → validating → awaiting_user`, repair back to `composing`, `* → cancelled`, lost heartbeat → `interrupted`), budgets from `organization_settings`, the heartbeat, the repair loop and the fallback surface. It binds the agent ports to the run's organization, session, case and run, so tool arguments never carry those ids.
- `repository.ts` — organization-scoped queries over `runs`, `messages` and `tool_executions`.
- `redact.ts` — argument hashing and the redacted summary stored in `tool_executions`.

Every state change and tool step writes its event through the events service in the same transaction as the row change. There are no HTTP routes yet (Phase 5).
