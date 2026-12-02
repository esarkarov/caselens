# Feature slice: sessions

One investigation session per case, shared by its viewers.

- `routes.ts` — `POST /cases/:caseId/session` (get or create, after the case visibility check).
- `service.ts` — `getOrCreateSession`, `getSessionForOrg`, `getVisibleSession` (foreign, hidden and missing are the same `404`), `lockSession` and `reserveNextSeq`.

**Lock order:** every transaction that writes session state calls `lockSession` (`SELECT … FOR UPDATE`) before any other write ([ADR 0011](../../../../../docs/adr/0011-sse-gateway.md#session-lock-order)).
