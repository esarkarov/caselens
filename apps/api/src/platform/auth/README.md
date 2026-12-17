# platform/auth

Better Auth (email + password, organization plugin) behind `AuthPort`, which resolves a `Principal { userId, organizationId, role }` per request. This is the only directory allowed to import `better-auth` (`pnpm check:boundaries`).

- `better-auth.ts`: `createAuth({ db, secret, appBaseUrl })` returns `{ port, admin, handler }`. `admin` holds the server-side `ensureUser`, `ensureOrganization` and `ensureMember` used by the seed and tests. `port.findMember(organizationId, userId)` reads a member's current name and role in one organization, or `null`; approvals use it to re-check the requester.
- `member-name.ts`: the one rule for member names. `ensureUser` refuses a name over `MEMBER_NAME_MAX` (200, the bound of `UsageRow.name`, pinned by its test); `shownMemberName` cuts a longer stored name to 200 characters ending with `…`, never splitting a character. Every response that names a member applies it before its `parse`: usage rows, the requester and decider of an action or approval, and the actor of an audit entry.
- `http.ts`: the `/api/v1/auth` mount, which forwards only `POST sign-in/email` and `POST sign-out` to Better Auth (every other path answers `404`), the `authenticate` preHandler (401 `unauthenticated`, adds `organizationId` to request logs) and `principalOf(request)`.

Decisions (role mapping, disabled sign-up, forced origin check, CSRF-token deferral): [ADR 0007](../../../../../docs/adr/0007-phase-2-backend.md).
