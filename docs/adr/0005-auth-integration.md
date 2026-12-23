# ADR 0005 — Authentication integration (Better Auth behind AuthPort)

- Status: Accepted; implemented in Phase 2 ([ADR 0007](0007-phase-2-backend.md)). Findings from [Spike C](../spikes/c-better-auth.md).

## Context

We need cookie sessions under the same-origin `/api` prefix, organizations (tenants), four product roles (`tier1`, `tier2`, `manager`, `admin`) and a principal resolved for every request. Drizzle must remain isolated in `packages/db`.

## Decision

- Mount Better Auth inside Fastify with one catch-all route at `/api/v1/auth/*` (`basePath: '/api/v1/auth'`). Requests are converted to a Web `Request` with `fromNodeHeaders`. `Set-Cookie` is copied via `getSetCookie()`.
- Use the organization plugin with custom access-control roles `tier1`, `tier2`, `manager` and `admin`, plus `creatorRole: 'admin'`. **Exactly one product role per membership**, as required by spec 3.5 ("A person has exactly one role per organization in the MVP"). Any other stored value resolves to no principal. Note that `admin` has no case actions in 3.5, so role permissions are not hierarchical.
- `AuthPort.resolvePrincipal(headers) → Principal | null`, where `Principal = { userId, organizationId, role }` is a Zod schema in `contracts`. The implementation is `getSession` + `getActiveMember`. Product authorization stays in our code, separate from validation.
- `packages/db` owns the Better Auth Drizzle schema (generated with `npx auth@<version> generate`, migrated with drizzle-kit). `apps/api/src/platform/auth` receives the Drizzle instance by injection and builds the adapter (`better-auth/adapters/drizzle`) itself, so `packages/db` never imports Better Auth and `apps/api` never imports Drizzle (ADR 0007).
- Sessions use `HttpOnly; SameSite=Lax; Path=/` cookies, plus `Secure` and the `__Secure-` prefix over HTTPS. Better Auth's origin check (`trustedOrigins`) stays on.

## Consequences

- Spec 9.1 requires CSRF protection by "origin check plus token". Better Auth supplies the origin check; the token mechanism for `/api/v1` mutations is deferred to Phase 7 (ADR 0007). Phase 2 has no mutating product routes.
- Fallback: keep `AuthPort` and swap the adapter (self-managed sessions plus OIDC) if Better Auth stops fitting.

## Amendment (2026-12-03): the auth mount is allowlisted

`/api/v1/auth/*` will serve only the Better Auth endpoints the product uses; every other path answers `404`.
Not enforced yet: the mount forwards every `GET` and `POST`. An inventory test and the allowlist come before member management ([roadmap](../architecture/architecture-migration-roadmap.md), M-8).

## Amendment (2026-12-10): the mount is an allowlist

The catch-all route is gone. The mount is now an allowlist of two routes, `POST /api/v1/auth/sign-in/email` and `POST /api/v1/auth/sign-out`; every other path answers `404` without reaching Better Auth. This enforces the 2026-12-03 amendment ([ADR 0007 amendment](0007-phase-2-backend.md#amendment-2026-12-10-g1-observed-and-closed-by-s1), slice S1). A new endpoint is added to the list in `platform/auth/http.ts` only when the product calls it.

## Status note (2026-12-18): AuthPort writes the member row

Phase 6 slice S10b adds three methods to `AuthPort`, decided by the owner in the [ADR 0013 status note](0013-actions-and-approvals.md#status-note-2026-12-18-slice-s10b-members-and-roles): `listMembers` reads an organization's members, `lockMembersForRoleChange` locks its admin rows and one target row in id order inside the caller's transaction, and `setMemberRole` writes `member.role`. They query Better Auth's `member` and `user` tables through Drizzle inside `platform/auth`, each filtered by organization. Better Auth's organization endpoints stay closed: the mount allowlist is unchanged, and the role change is the product route `PATCH /api/v1/members/:id`. `ensureUser` now also refuses an email longer than 320 characters.

## Status note (2026-12-23): the mount and the CSRF token (P7-S3)

The allowlist is unchanged: the same two routes, no new path. What the two routes do around Better Auth changed ([ADR 0014 status note](0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s3-built-d1)):

- **Sign-in** reads the new session through `AuthPort.resolveSession` (new: the session's id and end, and the principal or `null`) and adds the token cookie to Better Auth's cookies. A failure there does not undo the sign-in; `GET /me` issues the token later.
- **Sign-out** with a session needs that session's token before Better Auth is called, and its answer always clears the token cookie. Without a session it reaches Better Auth as before.
- The token's key is derived from the auth secret (HKDF, a fixed label); Better Auth's own use of the secret is unchanged. `resolvePrincipal` stays, built on `resolveSession`.
