# @caselens/api

Fastify HTTP API — the server half of the modular monolith.

| Path                        | Role                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`               | Process entry and composition root: config, logger, database handle, Better Auth, `buildApp`, listen, signal/crash handlers                                         |
| `src/app.ts`                | `buildApp(deps)` — side-effect free; creates feature services from the injected database and registers hooks and routes                                             |
| `src/runtime.ts`            | `createAgentRuntime` — wires the agent ports, the surfaces service and the run orchestrator (no HTTP routes yet, Phase 5)                                           |
| `src/server.ts`             | `startServer` and graceful shutdown (`ShutdownHook`s run in reverse order, bounded by `SHUTDOWN_TIMEOUT_MS`; closes the pool)                                       |
| `src/platform/config`       | The **only** place that reads environment variables (Zod-validated, fail-fast)                                                                                      |
| `src/platform/auth`         | Better Auth (the only importer), `AuthPort`, the principal `preHandler`, and the `/api/v1/auth/*` mount                                                             |
| `src/platform/errors`       | Central error handler, `AppError` and the `{ error: { code, message, requestId, issues? } }` envelope (codes from contracts)                                        |
| `src/platform/http`         | `GET /api/v1/healthz`, `GET /api/v1/readyz`, `GET /api/v1/me`; Zod input parsing and opaque cursors                                                                 |
| `src/platform/logging`      | Pino logger, request-id generation, redaction                                                                                                                       |
| `src/platform/{db,tracing}` | README-only (database wiring lives in `main.ts`; tracing deferred)                                                                                                  |
| `src/features/*`            | Vertical slices: `cases`, `policy`, `datasets` (with routes), `sessions`, `events`, `organizations`, `audit`, `surfaces`, `runs` (services only except where noted) |
| `src/scripts`               | `db:migrate`, `db:seed`, `db:reset`, `agent:run-fake`                                                                                                               |
| `src/testing`               | Unit-test fakes, integration harness and the `*.int.test.ts` suites                                                                                                 |

Routes (all under `/api/v1`; everything except `healthz`, `readyz` and `auth/*` requires a session cookie):

| Route                                       | Who                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------- |
| `GET /healthz`, `GET /readyz`               | public                                                               |
| `GET, POST /auth/*`                         | Better Auth (sign-in, sign-out, session); public sign-up is disabled |
| `GET /me`                                   | any member                                                           |
| `GET /cases`, `GET /cases/:caseId`          | `tier1` (own assigned cases), `tier2`, `manager`; `admin` gets 403   |
| `GET /sessions/:id/datasets/:dsId`          | same visibility as the session's case                                |
| `GET /policies`, `GET /policies/:versionId` | any member                                                           |

Agent runs (Phase 4): `startRun`, `cancelRun`, `retryRun` and `reapStaleRuns` live in the `runs` feature and are exercised by tests and `pnpm agent:run-fake <caseExternalRef> [scenario]`. A stale-run reaper starts with the API (`RUN_*` variables in `.env.example`). The API wires the deterministic fake runner until Phase 4B adds the SDK runner.

Scripts: `pnpm dev` (tsx watch), `pnpm build` (tsup → `dist/main.js`, workspace packages bundled), `pnpm start`, `pnpm test` (unit, no database), `pnpm test:integration` (needs PostgreSQL), `pnpm db:migrate`, `pnpm db:seed`, `pnpm db:reset`, `pnpm typecheck`, `pnpm lint`.

Error codes are the stable lowercase strings in `ErrorCode` (`@caselens/contracts`): `bad_request`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `validation_failed`, `internal_error`, `service_unavailable`. `issues` appears on validation failures.

Design decisions: [ADR 0007](../../docs/adr/0007-phase-2-backend.md).
