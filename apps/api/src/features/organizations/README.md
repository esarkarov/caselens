# Feature slice: organizations

`getSettings(orgId)` reads `organization_settings` and falls back to `DEFAULT_ORGANIZATION_SETTINGS` from `@caselens/contracts` when the row is missing. `getApprovalTtlMs(orgId)` reads the approval lifetime (`approval_ttl_ms`, 24 hours by default), which has no contract and no screen ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). No route. Organizations and members themselves belong to Better Auth (`platform/auth`).
