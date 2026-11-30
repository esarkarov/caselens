# Feature slice: sessions

Service only (no HTTP route until Phase 5): `getOrCreateSession(orgId, caseId, userId)` (one session per case), `getSessionForOrg(orgId, sessionId)`, and `reserveNextSeq(tx, orgId, sessionId)`. The last one locks the session row (`SELECT … FOR UPDATE`) and advances `last_seq` for the event writer.
