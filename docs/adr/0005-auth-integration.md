# ADR 0005 — Authentication integration (Better Auth behind AuthPort)

- Status: Proposed. Findings from [Spike C](../spikes/c-better-auth.md); implementation in Phase 2.

## Context

We need cookie sessions under the same-origin `/api` prefix, organizations (tenants), four product roles (`tier1`, `tier2`, `manager`, `admin`) and a principal resolved for every request. Drizzle must remain isolated in `packages/db`.

## Decision

- Mount Better Auth inside Fastify with one catch-all route at `/api/v1/auth/*` (`basePath: '/api/v1/auth'`). Requests are converted to a Web `Request` with `fromNodeHeaders`. `Set-Cookie` is copied via `getSetCookie()`.
- Use the organization plugin with custom access-control roles `tier1`, `tier2`, `manager` and `admin`, plus `creatorRole: 'admin'`. **Exactly one product role per membership**, as required by spec 3.5 ("A person has exactly one role per organization in the MVP"). Any other stored value resolves to no principal. Note that `admin` has no case actions in 3.5, so role permissions are not hierarchical.
- `AuthPort.resolvePrincipal(headers) → Principal | null`, where `Principal = { userId, organizationId, role }` is a Zod schema in `contracts`. The implementation is `getSession` + `getActiveMember`. Product authorization stays in our code, separate from validation.
- `packages/db` owns the Better Auth Drizzle schema (generated with `npx auth@<version> generate`, migrated with drizzle-kit) and builds the adapter from its own db instance. `apps/api/src/platform/auth` receives it by injection and never imports Drizzle.
- Sessions use `HttpOnly; SameSite=Lax; Path=/` cookies, plus `Secure` and the `__Secure-` prefix over HTTPS. Better Auth's origin check (`trustedOrigins`) stays on.

## Consequences

- Spec 9.1 requires CSRF protection by "origin check plus token". Better Auth supplies the origin check; the token mechanism for `/api/v1` mutations is still to be designed in Phase 2.
- Fallback: keep `AuthPort` and swap the adapter (self-managed sessions plus OIDC) if Better Auth stops fitting.
