# Feature slice: organizations

`getSettings(orgId)` reads `organization_settings` and falls back to `DEFAULT_ORGANIZATION_SETTINGS` from `@caselens/contracts` when the row is missing. `getApprovalTtlMs(orgId)` reads the approval lifetime (`approval_ttl_ms`, 24 hours by default), which has no contract and no screen ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). Organizations and members themselves belong to Better Auth (`platform/auth`).

Members ([ADR 0013 status note](../../../../../docs/adr/0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles)):

- `members.ts`: `createMembersService(db, { members, audit })`, for `admin` only (`403` otherwise). `list` answers the organization's members, at most 500; a larger organization gets `400`, never a cut list. `changeRole` runs in one transaction: it locks the admin rows and the target row through `AuthPort.lockMembersForRoleChange`, then answers `404` for an unknown or foreign member, `409` for the last admin and for one's own role, `200` without a write for the same role, and otherwise writes the role and the audit row `member.role_changed` with details `{from, to}`. The transaction locks no session row; `sessions/lock.test.ts` lists this file.
- `routes.ts`: `GET /members` and `PATCH /members/:id`, each parsing its input and its answer.
