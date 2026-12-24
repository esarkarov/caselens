# Web feature: settings

The `/settings` screen, for `admin` only. It holds the organization's members and their roles ([ADR 0013 status note](../../../../../docs/adr/0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles)).

- `queries.ts`: the members query (`GET /api/v1/members`) and `changeMemberRole` (`PATCH /api/v1/members/:id`).
- `role-change-outcome.ts`: every answer to a role change as a named outcome and its sentence. Only a `200` is shown as changed; a `409` shows the server's reason, and a request with no answer says the change may or may not have happened.
- `use-role-change.ts`: one change at a time; the list is read again after every answer.
- `components/member-settings.tsx`: a table of members. The caller's own row offers no change. Another row offers a role and a button, and the change runs after one confirmation that names the member and both roles. Other roles see that members are not available for them.
- A role change answered `429` (P7-S2, any role is limited) is the `rate_limited` outcome: not changed, with the wait from `Retry-After`.
- A role change whose CSRF token was refused (P7-S3) is the `not_verified` outcome: not changed, and the person is asked to reload the page.
- M0: the members table scrolls sideways inside its labelled region (`shared/ui/scroll-region.tsx`), not the page, down to 320 px.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
