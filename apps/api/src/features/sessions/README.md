# Feature slice: sessions

One investigation session per case, shared by its viewers.

- `routes.ts` — `POST /cases/:caseId/session` (get or create, after the case visibility check).
- `service.ts` — `getOrCreateSession`, `getSessionForOrg`, `getVisibleSession` (foreign, hidden and missing are the same `404`), `inLockedTransaction`, `lockSession` and `reserveNextSeq`.

**Lock order:** every transaction that writes session state is opened with `inLockedTransaction`, which takes the row lock (`SELECT … FOR UPDATE`) before the work runs; `lock.test.ts` fails on a `.transaction(` elsewhere in `features/` ([ADR 0011](../../../../../docs/adr/0011-sse-gateway.md#session-lock-order)).
