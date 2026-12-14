# Feature slice: audit

`append(orgId, { actorUserId, type, subjectType, subjectId, sessionId?, requestId, details }, executor?)` inserts into `audit_log`. `actorUserId` is `null` when the system acted (the approval expiry sweep). `appendOnce` writes a refusal once per actor, subject and reason. Pass a transaction as `executor` to audit atomically with the change. The application role can't `UPDATE`, `DELETE` or `TRUNCATE` the table.

The read side ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md#amendment-2026-12-15-slice-s9-built-the-log-audit-and-replay-screens-and-journey-5)):

- `reader.ts` — who reads what, and the cursor. The entries of one case follow the visibility of the case; the organization's list is for `manager` and `admin`, and an admin gets it without details. A cursor of another organization is refused.
- `details.ts` — the detail keys a reader may see, per audit type. **A new audit type shows no details until it is listed here.**
- `routes.ts` — `GET /sessions/:id/audit` and `GET /audit`.

Redaction and retention are Phase 7.
