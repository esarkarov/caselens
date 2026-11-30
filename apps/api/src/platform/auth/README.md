# platform/auth

Better Auth (email + password, organization plugin) behind `AuthPort`, which resolves a `Principal { userId, organizationId, role }` per request. This is the only directory allowed to import `better-auth` (`pnpm check:boundaries`).

- `better-auth.ts`: `createAuth({ db, secret, appBaseUrl })` returns `{ port, admin, handler }`. `admin` holds the server-side `ensureUser`, `ensureOrganization` and `ensureMember` used by the seed and tests.
- `http.ts`: the `/api/v1/auth/*` mount, the `authenticate` preHandler (401 `unauthenticated`, adds `organizationId` to request logs) and `principalOf(request)`.

Decisions (role mapping, disabled sign-up, forced origin check, CSRF-token deferral): [ADR 0007](../../../../../docs/adr/0007-phase-2-backend.md).
