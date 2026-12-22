# apps/api

Layout and routes: [README](README.md). Each slice has its own README.

## Slices

- A slice in `src/features/<name>/` has `index.ts` plus what it needs: `routes.ts`, `service.ts`, `repository.ts`, and modules named for what they do, never `utils`, `helpers`, `types` or `services`. Request and response schemas live in `@caselens/contracts`.
- A slice reaches another only through its `index.ts` (`api-feature-isolation`) and takes only types from it (`api-feature-type-only`); the instances are wired in `src/runtime.ts` and `src/app.ts`. Write `import type`: `import { type X }` passes `check:boundaries` but still loads the module, and lint (`no-import-type-side-effects`) is what rejects it.
- Cross-cutting code goes in `src/platform/`, which imports no feature (`api-platform-no-features`). Neither of these two rules covers `*.test.ts` files.
- Only `routes.ts` and `<x>-routes.ts` load `platform/auth` (for `principalOf`); every other feature file, tests included, takes only types from it (`api-feature-no-auth-runtime`). Member names are cut by `platform/member-name`.

## Data and requests

- Every repository function takes `organizationId` and applies it in every `WHERE`. The only exceptions are `findStale` in `runs`, for the process reaper, and `findExpiredApprovals` in `actions`, for the approval expiry sweep ([ADR 0007](../../docs/adr/0007-phase-2-backend.md), amendment and status note). Don't copy them, and don't reach them from a request.
- Services open transactions, repositories hold queries. Query operators come from `@caselens/db`; `drizzle-orm` can't be imported here.
- Open a transaction that writes session state with `sessions.inLockedTransaction`, which locks the session first, and write its event in that transaction with the row change. A writer handed a `tx` relies on that lock. A new `.transaction(` in a feature fails `features/sessions/lock.test.ts`. Executor writes go through the fenced function ([ADR 0011](../../docs/adr/0011-sse-gateway.md#executor-fencing)).
- Authorization happens in services. Validate request input with `parseInput` in the route (a `400`); a service parses its own input with `Schema.parse` (a `500`, roadmap M-3). Answer errors through `platform/errors`.
- Log a failure through `describeFailure`, never an error object: messages, causes, query values and PostgreSQL `detail` can hold customer text (ADR 0014, D6).
- Contracts schemas are the DTOs: add no backend `dto/` or `mappers/` layer. A service maps its rows to the contract shape.
- A response `parse` doesn't strip inside a JSON-typed field (`JsonObject`). The service that fills one projects it explicitly, audit `details` included.

## Migrations

Change `packages/db/src/*-schema.ts`, then run `pnpm --filter @caselens/db db:generate` and keep the new SQL together with `meta/`. Migrations are roll-forward only ([runbook](../../docs/runbook.md)). Apply them with `pnpm db:migrate`; never `drizzle-kit migrate` or `push`.

## Tests

`pnpm test` needs no database. The `*.int.test.ts` suites in `src/testing` need PostgreSQL (`pnpm db:up`, then `pnpm test:integration`). They share one database, so scope anything that sweeps or deletes to your own tenant.
