# Spike C — Better Auth inside Fastify

Date: 2026-11-29. Status: complete. Sources: [`c-better-auth/`](c-better-auth/) (`auth.ts`, `db.ts`, `server.ts`, `flow.ts`, `flow-output.json`).

## Question

Can Better Auth be mounted inside our Fastify API under the same-origin `/api` prefix, with:

- cookie sessions that work through the web origin
- the organization plugin, with memberships mapped to the four product roles `tier1`, `tier2`, `manager`, `admin`
- a `Principal { userId, organizationId, role }` resolved behind an `AuthPort`
- the Drizzle adapter receiving a db instance built in `packages/db`, so Drizzle stays isolated?

## Method

- Read the official docs for Fastify integration, the organization plugin and the Drizzle adapter, and checked the installed type definitions of `better-auth@1.7.29`.
- Built a throwaway project in a scratch directory, outside the workspace, with better-auth 1.7.29, @better-auth/drizzle-adapter 1.7.29, fastify 5.12.8, drizzle-orm 0.45.4 and pg 8.23.1. **Nothing was added to the repo's dependencies.**
- Generated the Drizzle schema with the official CLI (`npx auth@1.7.29 generate --config auth-cli.ts --output auth-schema.ts`). Pushed it with drizzle-kit 0.31.11 into a throwaway database `spike_c` in the Compose Postgres (18.7, port 55432). The database was dropped afterwards.
- Ran the spike Fastify server on `:4000` and `pnpm dev:web` on `:3000`, then drove the full flow **through the web origin's `/api` rewrite** (`flow.ts`).

## Confirmed

- **Mounting.** One catch-all `app.route({ method: ['GET','POST'], url: '/api/v1/auth/*' })` converts the Fastify request into a Web `Request`, using `fromNodeHeaders` from `better-auth/node` and `JSON.stringify(request.body)`. It calls `auth.handler(req)` and copies status, headers and body back, as in the official Fastify guide. `basePath: '/api/v1/auth'` keeps auth under our versioned prefix.
- **Cookies.** We copy `Set-Cookie` with `response.headers.getSetCookie()` into a single `reply.header('set-cookie', array)` call, which avoids folding multiple cookies into one header. Sign-up returned a `better-auth.session_token` cookie with `Max-Age=604800; Path=/; HttpOnly; SameSite=Lax`. It travelled through the Next rewrite unchanged and was accepted on subsequent requests. Over HTTPS, Better Auth uses the `__Secure-` prefix (seen in its cookie source, not exercised).
- **CSRF / origin check.** A sign-up with `Origin: http://evil.example` got `403 {"code":"INVALID_ORIGIN"}`; the trusted origin (`http://127.0.0.1:3000`) was accepted.
- **Organization plugin and roles.** We defined custom roles with `createAccessControl` from `better-auth/plugins/access` and `organization({ ac, roles: { tier1, tier2, manager, admin }, creatorRole: 'admin' })`. Results from `flow-output.json`:
  - The creator's principal resolved as `role: "admin"`.
  - `auth.api.addMember({ body: { userId, role: 'tier1' } })` followed by `set-active` resolved to `role: "tier1"`.
  - `update-member-role` with `['tier1','manager']` is accepted and stored as `"tier1,manager"`. The docs confirm that multiple roles are stored comma-separated.
- **Active organization.** `session.activeOrganizationId` exists in the generated schema and on `auth.api.getSession()`. `/api/v1/me` returned 401 before an organization was active.
- **AuthPort.** `resolvePrincipal(headers)` = `auth.api.getSession({ headers })` + `auth.api.getActiveMember({ headers })` produced correct principals. Anonymous requests got 401.
- **Drizzle isolation.** `createAuth(db, schema)` receives the Drizzle instance and schema from `db.ts`, the stand-in for `@caselens/db`. The HTTP layer never imports `drizzle-orm`. In the product, the auth module that calls `drizzleAdapter(...)` must therefore live in `packages/db`, or receive an adapter built there.

## Assumed / unverified

- Production cookie behaviour over HTTPS (`Secure`, `__Secure-` prefix), cross-subdomain setups, and session refresh and expiry edge cases.
- Rate limiting, email verification, password reset and invitations were not exercised.
- Whether `@better-auth/drizzle-adapter` imports `drizzle-orm` itself at runtime. It's a transitive import that our boundary rule wouldn't see. It doesn't change the decision, because only `packages/db` will import the adapter.
- Behaviour with `@fastify/cors`: not needed under same-origin and not tested.

## Limitations

- The schema was created with `drizzle-kit push` against a throwaway database. Phase 2 must use generated migrations.
- `@better-auth/cli` on npm is stale (1.4.21 pins better-auth 1.4.21). The maintained generator is the `auth` package (`npx auth@<same version> generate`).
- Fastify parses JSON bodies before the auth route, and the handler re-serialises them. Non-JSON auth bodies (for example form posts) were not tested.

## Decision

Better Auth fits. Proposed shapes for Phase 2:

```ts
// packages/contracts: Zod schemas, types inferred
export const ProductRole = z.enum(['tier1', 'tier2', 'manager', 'admin']);
export const Principal = z.object({
  userId: z.string(),
  organizationId: z.string(),
  role: ProductRole,
});

// apps/api/src/platform/auth
export interface AuthPort {
  resolvePrincipal(headers: Headers): Promise<Principal | null>;
}
```

- The `organization` plugin's member role is the source of truth for the product role.
- **Policy: exactly one product role per membership.** Anything else (empty, unknown or multi-valued) resolves to no principal (401/403) instead of guessing precedence. This needs PRD confirmation (see Impact).
- Authorization (role → permission) stays in our own code and is separate from validation. Better Auth's access-control statements are used only for its own organization-management endpoints.
- Fallback if Better Auth stops fitting: keep `AuthPort` and replace the adapter with a self-hosted session table plus an OIDC provider. Nothing outside `platform/auth` would change.

- **Spec 3.5 permissions:** the role statements in `c-better-auth/auth.ts` are illustrative only. In the spec, `admin` has **no case actions** (it manages members and views usage), so it is not a superset role. Phase 2 must encode the 3.5 table in our own authorization code.
- **Spec 9.1 CSRF:** the spec asks for an "origin check plus token" on mutating routes. Better Auth gives the origin check (verified), but a CSRF token for our own `/api/v1` mutations is not provided by this spike. It must be designed in Phase 2 and hardened in Phase 7.

## Impact on the PRD

- **Resolved by the spec:** section 3.5 says "A person has exactly one role per organization in the MVP". Better Auth would allow several (stored comma-separated), so `AuthPort` must reject anything other than exactly one known role, as the spike does.
- The creator of an organization becomes `admin` (`creatorRole: 'admin'`); there is no separate `owner` role.
- Auth endpoints live under `/api/v1/auth/*`.
