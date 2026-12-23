# Feature slice: audit

`append(orgId, { actorUserId, type, subjectType, subjectId, sessionId?, requestId, details }, executor?)` inserts into `audit_log`. `actorUserId` is `null` when the system acted (the approval expiry sweep). `appendOnce` writes a refusal once per actor, subject and reason; it takes a transaction-scoped advisory lock on that key first (`lockDedupeKey`), last in the lock order of [ADR 0011](../../../../../docs/adr/0011-sse-gateway.md#status-note-2026-12-23-the-audit-dedupe-lock-p7-s5), so identical calls at once write one row. Pass a transaction as `executor` to audit atomically with the change. The application role can't `UPDATE`, `DELETE` or `TRUNCATE` the table.

The read side ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md#amendment-2026-12-15-slice-s9-built-the-log-audit-and-replay-screens-and-journey-5)):

- `reader.ts` — who reads what, and the cursor. The entries of one case follow the visibility of the case; the organization's list is for `manager` and `admin`, and an admin gets it without details. A cursor of another organization is refused.
- `details.ts` — the detail keys a reader may see, per audit type. **A new audit type shows no details until it is listed here.**
- `routes.ts` — `GET /sessions/:id/audit` and `GET /audit`. Each successful read writes one `sensitive read` log line (`logSensitiveRead` in `platform/logging`), never an audit row.

Types written outside this slice in P7-S5: `member.role_change_refused` (`organizations`) and `auth.signed_in` (`app.ts`, from `platform/auth`'s `recordSignIn`). Both are listed in `details.ts`.

Redaction and retention are Phase 7.
