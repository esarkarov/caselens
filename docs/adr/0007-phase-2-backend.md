# ADR 0007 — Phase 2 backend: data layer, auth, event log

- Status: Accepted (Phase 2, 2026-12-01). Implements [ADR 0005](0005-auth-integration.md).

## Context

Phase 2 adds persistence, authentication, tenant isolation and the event log (spec 3.5, 5.4, 7, 8, 9.1, 9.2, 10). There's no model or agent yet. Several choices below were fixed before implementation. They're recorded here so later phases don't reopen them by accident.

## Decision

### Data layer

- **Driver:** `pg` (node-postgres) 8.23.1. Drizzle's PostgreSQL quick-start and Better Auth's Drizzle adapter both document it first, and Spike C ran on it. Only `packages/db` imports it (boundary rule `drizzle-only-in-db`).
- **Tables:** the nine Phase 2 product tables from spec 8.2 (`organization_settings`, `cases`, `sessions`, `events`, `datasets`, `dataset_rows`, `policy_versions`, `policy_clauses`, `audit_log`), plus the seven Better Auth tables. `messages`, `runs`, `surfaces`, `tool_executions`, `actions` and `approvals` don't exist yet. `run_id` is nullable text with no FK until `runs` lands in Phase 4.
- **Ids:** prefixed text ids generated in application code (`cas_`, `ses_`, `ds_`, `pol_`, `pcl_`, `aud_` + 32 hex characters, `newId()` in `@caselens/contracts`). Better Auth keeps its own ids for users and organizations.
- **Organization scoping:** every product table has `organization_id` (not null, FK to `organization`, leading column of an index) and `created_at` (`timestamptz(3)`, millisecond precision so cursors round-trip through JavaScript `Date`). Child tables keep their own `organization_id`. A **composite FK** `(organization_id, parent_id) → parent(organization_id, id)` makes it impossible to store a child row in a different organization from its parent. That covers sessions → cases, events/datasets/audit → sessions, dataset_rows → datasets and clauses → versions. Every repository function takes `organizationId` first and applies it in every `WHERE`. Spec 8.2 also asks for `organization_id` as the first column of composite keys "where relevant". For `events` and `dataset_rows` we keep the explicit spec PKs `(session_id, seq)` and `(dataset_id, idx)` and add a separate `organization_id` index.
- **Query API:** `apps/api` may not import `drizzle-orm`. `@caselens/db` therefore exports the typed client, the tables and a few operators (`and`, `eq`, `gt`, `asc`, `desc`, `sql`). Feature repositories in `apps/api` build queries with them. This keeps the ORM a single-package dependency, but repositories are written against Drizzle's query API. Swapping the ORM would mean rewriting them.
- **Migrations:** `drizzle-kit generate` (no credentials needed) writes SQL into `packages/db/migrations`, which is committed and roll-forward only. They run through Drizzle's programmatic migrator, `runMigrations(adminUrl)`, never `drizzle-kit migrate/push`. `packages/db` reads no environment variables. URLs are passed in. So `drizzle.config.ts` needs no env exception, and the ADR 0002 note about one is obsolete.
- **Database roles:** migrations run as the owner (`DATABASE_ADMIN_URL`). The API runs as a restricted role (`DATABASE_URL`). `pnpm db:migrate` runs `applyAppRole`, which is idempotent and runs in one transaction. It creates or updates the role from the user and password embedded in `DATABASE_URL` (`LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`), grants `CONNECT`, `USAGE` on `public` and `SELECT, INSERT, UPDATE, DELETE` on all tables, then `REVOKE UPDATE, DELETE, TRUNCATE ON audit_log`. No secret appears in committed SQL. It refuses an app role equal to the owner, an unsafe role name, a password under 12 characters, or a different database.

### AuthPort and roles

- Better Auth 1.7.29 (email + password, organization plugin) lives only in `apps/api/src/platform/auth` (boundary rule `better-auth-only-in-platform-auth`). It receives the Drizzle instance from `@caselens/db`. The adapter is imported from `better-auth/adapters/drizzle`, the documented path, so `@better-auth/drizzle-adapter` isn't a direct dependency.
- Mounted at **`/api/v1/auth/*`**, the path verified in Spike C and ADR 0005. The Phase 2 brief said `/api/auth/*`. We kept the verified, versioned path.
- `AuthPort { resolvePrincipal(request) → Principal | null; getOrganization(id) }`. A `preHandler` on every protected route resolves the principal or answers `401 unauthenticated`. It also attaches `organizationId` to the request and reply loggers. Authorization happens in the services.
- **Role mapping:** the member role must be exactly one of `tier1`, `tier2`, `manager`, `admin`. Anything else, including comma-separated multi-roles, resolves to no principal. A unique index on `member (organization_id, user_id)` enforces one membership per organization. The only reviewed change to the generated Better Auth schema is that index plus dropping the generated `relations` (adapter joins are off). A session hook sets `activeOrganizationId` when the user has exactly one membership.
- **Hardening of library defaults:** HTTP sign-up is disabled (`disabledPaths: ['/sign-up/email']`). Users are created server-side by the seed. Users can't create organizations (`allowUserToCreateOrganization: false`). None of the four roles holds Better Auth organization-management permissions, because member and role changes must go through our own audited endpoints (spec 9.1, Phase 6). The origin check is forced on with `advanced.disableOriginCheck: false`. Better Auth otherwise **skips it when `NODE_ENV=test`**, which the integration suite exposed.
- **CSRF:** Phase 2 relies on Better Auth's origin check, which is verified: `403` for untrusted origins, even with a valid cookie. Phase 2 has no mutating `/api/v1` product routes. The CSRF token from spec 9.1 is deferred to Phase 7 and listed as a gap in the threat model.
- Better Auth reads a few environment variables itself (for example `NODE_ENV`, `BETTER_AUTH_URL`). We pass every setting explicitly, but this library behaviour sits outside our env-access rule.

### Event `seq` concurrency

`appendEvent(tx, …)` runs inside the caller's transaction. The sessions service locks the session row with `SELECT last_seq … FOR UPDATE`, scoped by organization, and writes `last_seq + 1`. The events service then inserts `(session_id, seq)`. There's no Postgres sequence and no `MAX(seq)+1`. Concurrent writers queue on the row lock. A rollback undoes both the counter and the event, so no gap appears. The PK `(session_id, seq)` is a final guard against duplicates. The events feature never touches the `sessions` table directly; it calls `sessions.reserveNextSeq` (spec 7.4).

### Health and case visibility

- `GET /api/v1/health` was replaced by `GET /api/v1/healthz` (liveness) and `GET /api/v1/readyz` (readiness: `select 1` with a 2 s timeout; `503 service_unavailable` in the error envelope when it fails). Both are public. This is a breaking route change for anything that polled `/health`.
- **Case visibility (assumption, needs PRD confirmation):** `tier1` sees cases assigned to them, `tier2` and `manager` see every case in their organization, and `admin` gets `403 forbidden` on case routes (spec 3.5 "No case actions"). A case outside a caller's visibility returns `404 not_found`, not 403, so ids don't leak existence. Dataset pages inherit the visibility of the session's case. `GET /policies*` is open to every authenticated role.
- **Seeding** lives in `apps/api` (`src/scripts`), not in `packages/fixtures`. The 7.3 graph has no `fixtures → db` edge, while 7.2 lists fixtures as "used by … api (seeding)". We read that as api using fixture data. `packages/fixtures` stays pure data.

## Phase 2 dependency notes

| Package              | Version             | Where                   | Notes                                                                                |
| -------------------- | ------------------- | ----------------------- | ------------------------------------------------------------------------------------ |
| `better-auth`        | 1.7.29              | `apps/api`              | Latest on 2026-12-01 (published 2026-11-28); passed pnpm's `minimumReleaseAge` gate. |
| `pg`                 | 8.23.1              | `packages/db`           | Latest.                                                                              |
| `@types/pg`          | 8.23.1              | `packages/db` (dev)     | Latest.                                                                              |
| `@types/node`        | 26.6.11             | `packages/db` (dev)     | Same pin as the rest of the repo; `packages/db` now uses `node:fs`/`node:url`.       |
| `drizzle-orm`/`-kit` | 0.45.4 / 0.31.11    | `packages/db`           | Unchanged from Phase 1; within Better Auth's peer ranges.                            |
| Schema generator     | `auth@1.7.29` (CLI) | run once via `pnpm dlx` | Not a dependency. `@better-auth/cli` is stale (Spike C).                             |

Adjustments:

- `drizzle-orm` is installed once. Better Auth's adapter brings drizzle-orm's optional `kysely` peer, and pnpm (`dedupePeerDependents`, on by default) resolves `packages/db` to the same peer variant, so the lockfile has a single `drizzle-orm@0.45.4(@types/pg@8.23.1)(kysely@0.29.9)(pg@8.23.1)` entry. An earlier note here said there were two copies. That came from a stale directory in a local `node_modules/.pnpm`, not from the lockfile. Checked in Phase 3 with a clean-copy install.
- `tsup` bundles workspace packages, so `@caselens/db` brings CommonJS `pg` into the ESM bundle. A `createRequire` banner in `apps/api/tsup.config.ts` lets the bundled code load Node built-ins. The built `dist/main.js` was started and exercised.
- Phase 1 follow-up: the dependency-cruiser `exclude` pattern `(^|/)dist/` also matched resolved npm paths (`node_modules/…/dist/index.mjs`). Imports of such packages (`ai`, `better-auth`) were silently dropped, so their isolation rules could never fire. It now matches only workspace build outputs, and the fixture npm modules use a `dist/` entry so the regression is tested.

### Money

Amounts are integers in **minor units** plus an **ISO 4217 currency code**: `Money = { amountMinor, currency }` in `@caselens/contracts`. Floats and formatted strings are never used for amounts. `MinorAmount` is a non-negative safe integer. Policy limits (`refundApprovalLimitMinor`) are minor units in the organization's currency. The MVP has one currency per organization and doesn't store it on the policy yet.

Limitation: the MVP accepts only `USD`, `EUR` and `GBP` (`CURRENCIES`), which all have 2 minor digits (`CURRENCY_MINOR_DIGITS`). Supporting currencies with 0 or 3 minor digits (JPY, KWD) needs a per-currency exponent table first.

## Consequences

- Tenant isolation rests on repository discipline (tested by the isolation suite), backed by the composite FKs. Row-level security remains a possible later hardening (spec 8.2).
- The application role can't rewrite history in `audit_log`. A future retention purge (Phase 7) must run as the owner.
- Integration tests need PostgreSQL (`pnpm test:integration`); `pnpm test` still runs without it.

## Amendment (2026-12-02): the stale-run reaper reads across organizations

The rule under _Data layer_ stands: every repository function takes `organizationId` and applies it in every `WHERE`. Stale-run recovery ([ADR 0010](0010-agent-integration.md)) needs one exception, recorded here.

- **The query:** `findStale` in `apps/api/src/features/runs/repository.ts` takes `organizationId` optionally. Without it, it returns active runs whose heartbeat is older than the cutoff, in every organization.
- **Who sweeps every organization:** only the process reaper. `main.ts` calls `runs.startReaper` after the server has started, and its timer calls `reapStaleRuns()` without a scope. It runs outside any request and has no principal. No route, Fastify hook or script calls `reapStaleRuns`, `startReaper` or `findStale`. A caller may pass `{ organizationId }` to narrow a sweep, as the tests do.
- **Writes stay scoped:** each run found gets its own transaction, which locks the session, marks the run interrupted if it is still stale, appends `run.error` and writes the audit entry, all with that run's `organizationId`.
- **Not a pattern:** no other repository function may leave out the organization filter. Another cross-organization query needs its own amendment.
- **Checked by:** `apps/api/src/features/runs/reaper.test.ts` fails when another production source file names one of those three functions. `apps/api/src/testing/reaper-scope.int.test.ts` runs a scoped and an unscoped sweep over two organizations.
- **Limits:** the restriction rests on call sites. `runsRoutes` receives the whole runs service, so the types don't stop a route from calling the sweep, and the test is a text search. A sweep also has no per-run error handling: a run whose transaction keeps failing ends each sweep there, which delays recovery for the runs ordered after it, in any organization.

## Amendment (2026-12-03): visibility confirmed, sweeps and operators

- The owner confirmed case visibility under _Health and case visibility_: it is no longer an assumption, although PRD 8.3 words the `GET /cases` roles differently. `@caselens/db` also exports `inArray`, `isNotNull` and `lt`.
- The sweep becomes `reapAll()` (the timer only) and `reapInOrganization(organizationId)`, routes get only the run commands they call, and a run that fails to be reaped is logged and skipped. Not built yet ([roadmap](../architecture/architecture-migration-roadmap.md), M-4).
- A second cross-organization query is allowed when actions are built: marking `pending_approval` rows past `expires_at` as `expired`. It needs its own guard and a two-organization test.

## Status note (2026-12-04)

- Per-run error handling in the stale-run sweep is built; the M-4 line under _Amendment (2026-12-03)_ listed it as not built.
- The rest of M-4 (narrowed run commands, explicit sweep scope) is still to do ([roadmap](../architecture/architecture-migration-roadmap.md), M-4).

## Status note (2026-12-10)

- _Hardening of library defaults_ says that none of the four roles holds Better Auth organization-management permissions. The configuration is as described, but it does not have that effect for `admin`, which is also `creatorRole`: in better-auth 1.7.29, `update-member-role` grants the creator role every permission. An organization `admin` can therefore change member roles through the mount, with no audit row, to `owner`, `member` or several roles at once included; such an account then resolves to no principal. Separately, any member can call `list-members` and `leave` (the last `admin` is refused).
- Verified by reading the installed library and `platform/auth`; not exercised against a running API. [Spike C](../spikes/c-better-auth.md) recorded a successful role update by the creator, with different role permissions.
- Decided, not built: only sign-in and sign-out stay open on the mount ([ADR 0013](0013-actions-and-approvals.md#amendment-2026-12-10-phase-6-step-1-decisions-and-gate-a), [roadmap](../architecture/architecture-migration-roadmap.md#phase-6-slices), slice S1).

## Amendment (2026-12-10): G1 observed and closed by S1

- Observed through the mount before the fix, with the web `Origin` and a fresh test organization: an `admin` calling `POST organization/update-member-role` got `200` and the `tier2` member's role became `owner`, after which that user's `/me` answered `401`. A `tier1` member got `200` from `GET organization/list-members` (every member's name and email) and `200` from `POST organization/leave`, which deleted the membership. The sole `admin` calling `leave` got `400`. `organization/update` answered `403` and `organization/remove-member` `401`, with no change. `POST update-user` answered `200` and renamed the user. Of the 126 paths better-auth 1.7.29 defines, 51 answered (53 method and path pairs); `sign-up/email` answered `404`, while `change-password`, `change-email`, `reset-password`, `request-password-reset`, `delete-user` and `organization/create` reached their handlers.
- Closed by slice S1: the mount registers only `POST /api/v1/auth/sign-in/email` and `POST /api/v1/auth/sign-out` and forwards each to Better Auth at its own path. Every other method and path answers the standard `404` envelope without reaching Better Auth (`platform/auth/http.test.ts`, `testing/auth-mount.int.test.ts`). The `Origin` check is unchanged.

## Status note (2026-12-10): the approval expiry sweep is built

The second cross-organization query allowed under _Amendment (2026-12-03)_ is built with slice S4 ([ADR 0013](0013-actions-and-approvals.md#amendment-2026-12-10-slice-s4-built-approvals-and-expiry)).

- **The query:** `findExpiredApprovals` in `apps/api/src/features/actions/approval-repository.ts` takes `organizationId` optionally. Without it, it returns `pending` approvals past `expires_at` in every organization, as ids only (organization, session, approval, action).
- **Who sweeps every organization:** only the timer. `main.ts` calls `actions.startExpirySweep` once a minute after the server has started, and closes it on shutdown. `expireApprovalsInOrganization(organizationId)` narrows a sweep, as the tests do; no route calls either.
- **Writes stay scoped:** each approval found gets its own `sessions.inLockedTransaction` with its `organizationId`, which marks the approval and the action `expired` only if the approval is still pending and past `expires_at`, appends `approval.updated` and writes the audit row with a null actor. A row that fails is logged with its ids and an error code, and the sweep goes on.
- **Checked by:** `apps/api/src/features/actions/expiry-sweep.test.ts`, a text guard on which files may name `findExpiredApprovals`, `expireAllApprovals`, `expireApprovalsInOrganization` and `startExpirySweep`, and that `routes.ts` names no expiry; `apps/api/src/testing/approvals.int.test.ts` runs a scoped and an unscoped sweep over two organizations and a sweep whose first row fails.
- **Limits:** as for `findStale`, the restriction rests on call sites and a text search; the routes receive the whole actions service.

## Status note (2026-12-10): M-4 complete, the sweep scope is explicit

Slice S5 finished M-4 ([ADR 0013 S5 amendment](0013-actions-and-approvals.md#amendment-2026-12-10-slice-s5-built-interactions-and-the-requester-reject)). This narrows _Who sweeps every organization_ of _Amendment (2026-12-02)_; the query `findStale` is unchanged.

- `reapStaleRuns(scope?)` is gone. `reapAll()` sweeps every organization and is called only by the timer that `startReaper` starts from `main.ts`. `reapInOrganization(organizationId)` takes a required organization, so a forgotten argument no longer means every tenant; the tests use it.
- The run routes receive only `startRun`, `startInteraction`, `cancelRun` and `retryRun` by type, so a route cannot name the sweep.
- **Checked by:** `apps/api/src/features/runs/reaper.test.ts`, a text guard on which production files may name `findStale`, `reapAll`, `reapInOrganization` and `startReaper`, that none names `reapStaleRuns`, and that `routes.ts` names no reaper; `apps/api/src/testing/reaper-scope.int.test.ts`, a scoped and an unscoped sweep over two organizations and a sweep whose first run fails.
- **Limits:** as before, the restriction rests on call sites and a text search.
- **Addendum (2026-12-11):** `app.ts` still receives the whole runs service, for `readStreamState`, the snapshots service and `shutdown`; only the routes are narrowed.
