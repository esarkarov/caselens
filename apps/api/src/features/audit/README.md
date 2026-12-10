# Feature slice: audit

`append(orgId, { actorUserId, type, subjectType, subjectId, sessionId?, requestId, details }, executor?)` inserts into `audit_log`. `actorUserId` is `null` when the system acted (the approval expiry sweep). `appendOnce` writes a refusal once per actor, subject and reason. Pass a transaction as `executor` to audit atomically with the change. The application role can't `UPDATE`, `DELETE` or `TRUNCATE` the table. There's no read route or redaction yet (Phases 6–7).
