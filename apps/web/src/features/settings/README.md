# Web feature: settings

The `/settings` screen, for `admin` only. It holds the organization's members and their roles ([ADR 0013 status note](../../../../../docs/adr/0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles)).

- `api/members.ts`: the members query (`GET /api/v1/members`) and `changeMemberRole` (`PATCH /api/v1/members/:id`). `components/member-settings.tsx` reads the query.
- `models/role-change-outcome.ts`: every answer to a role change as a named outcome. `api/role-change-error.ts` reads it from an error, and `utils/explain-role-change.ts` has its sentence and tone. Only a `200` is shown as changed; a `409` shows the server's reason, and a request with no answer says the change may or may not have happened.
- `hooks/use-role-change.ts`: one change at a time; the list is read again after every answer. After an unexpected error it says that the change may not be known, reads the list again, passes the error on and is free for another change: the server writes nothing for a role that is already set.
- `components/member-settings.tsx`: a table of members. The caller's own row offers no change. Another row offers a role and a button, and the change runs after one confirmation that names the member and both roles. Other roles see that members are not available for them.
- A role change answered `429` (P7-S2, any role is limited) is the `rate_limited` outcome: not changed, with the wait from `Retry-After`.
- A role change whose CSRF token was refused (P7-S3) is the `not_verified` outcome: not changed, and the person is asked to reload the page.
- M0: the members table scrolls sideways inside its labelled region (`shared/ui/scroll-region.tsx`), not the page, down to 320 px.
- M16: below 640 px the members are cards. A change that is not possible has its reason beside the button (no other role chosen, a change still open, the only administrator), and the own row says so in words.
- `constants/role-permissions.ts` (M16): what each role may do, in codes. `tests/repo/src/role-permissions.test.ts` runs the API's rules and fails when a row differs; change both together. `components/role-permissions-table.tsx` shows it with the refund limits of the active policy, without a currency.
- U2: the heading, the introduction and the role table are there at once; `components/member-skeleton.tsx` is the shape of the members. When a later read of the members or of `/me` fails, the list stays with a warning (B129), except after a refusal. "Try again" reads only what failed.
- U3: while a role change is sent, the button of that member says "Changing…", and the result is a quiet line that keeps the place of the answer. The buttons of the other members wait.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
