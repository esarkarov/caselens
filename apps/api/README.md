# @caselens/api

Fastify HTTP API — the server half of the modular monolith.

| Path                        | Role                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`               | Process entry and composition root: config, logger, database handle, Better Auth, `buildApp`, listen, signal/crash handlers                                                                                                                                                                                                     |
| `src/app.ts`                | `buildApp(deps)` — side-effect free; creates the snapshots service and the event gateway, registers hooks and routes                                                                                                                                                                                                            |
| `src/runtime.ts`            | `createAgentRuntime` — wires the feature services, the agent ports and the run orchestrator; `buildApp` receives it                                                                                                                                                                                                             |
| `src/server.ts`             | `startServer` and graceful shutdown (`ShutdownHook`s run in reverse order, bounded by `SHUTDOWN_TIMEOUT_MS`; closes the pool)                                                                                                                                                                                                   |
| `src/platform/config`       | The **only** place that reads environment variables (Zod-validated, fail-fast)                                                                                                                                                                                                                                                  |
| `src/platform/auth`         | Better Auth (the only importer), `AuthPort`, the principal `onRequest` hook, the `/api/v1/auth/*` mount and `GET /api/v1/me`                                                                                                                                                                                                    |
| `src/platform/errors`       | Central error handler, `AppError` and the `{ error: { code, message, requestId, issues? } }` envelope (codes from contracts); a `5xx` is logged through `describeFailure`. M9: an `AppError` may carry a `reason` from `ErrorReason`, sent as `error.reason`; only the unknown-cost refusal sets one                            |
| `src/platform/http`         | `GET /api/v1/healthz`, `GET /api/v1/readyz`; request input parsing (`parseInput`, a `400`) and opaque cursors                                                                                                                                                                                                                   |
| `src/platform/member-name`  | `shownMemberName` and `assertMemberName`: the one rule for member names (`MEMBER_NAME_MAX`, 200, the bound of `UsageRow.name`); features import it without loading Better Auth                                                                                                                                                  |
| `src/platform/hashing`      | `hashJson`: SHA-256 of a JSON value with sorted object keys (tool and action arguments)                                                                                                                                                                                                                                         |
| `src/platform/logging`      | Pino logger, request-id generation, redaction, `describeFailure`: the one rule for logging a failure (names, codes, constraint, table, frames, a model provider's status, error type and request id; never a message, a body or query values); `describeRequest`, the request line without its query string; `logSensitiveRead` |
| `src/platform/{db,tracing}` | README-only (database wiring lives in `main.ts`; tracing deferred)                                                                                                                                                                                                                                                              |
| `src/features/*`            | Vertical slices: `cases`, `policy`, `datasets`, `sessions`, `runs`, `events`, `snapshots`, `actions`, `audit`, `usage`, `organizations` (with routes); `surfaces` (services only)                                                                                                                                               |
| `src/scripts`               | `db:migrate`, `db:seed`, `db:reset`, `agent:run-fake`; `e2e-reset.ts` and `e2e-history.ts`, run only by the end-to-end harness and only on a database whose name ends in `_e2e`                                                                                                                                                 |
| `src/testing`               | Unit-test fakes, integration harness and the `*.int.test.ts` suites                                                                                                                                                                                                                                                             |

Routes (all under `/api/v1`; everything except `healthz`, `readyz` and `auth/*` requires a session cookie):

| Route                                                    | Who                                                                      |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| `GET /healthz`, `GET /readyz`                            | public                                                                   |
| `POST /auth/sign-in/email`, `POST /auth/sign-out`        | Better Auth; every other `/auth/*` path answers `404`                    |
| `GET /me`                                                | any member                                                               |
| `GET /cases`, `GET /cases/:caseId`                       | `tier1` (own assigned cases), `tier2`, `manager`; `admin` gets 403       |
| `GET /sessions/:id/datasets/:dsId`                       | same visibility as the session's case                                    |
| `POST /cases/:caseId/session`                            | same visibility as the case                                              |
| `GET /sessions/:id/snapshot`                             | same visibility as the session's case                                    |
| `GET /sessions/:id/events` (SSE)                         | same visibility; four open streams per user                              |
| `GET /sessions/:id/log`, `GET /sessions/:id/audit`       | same visibility as the session's case                                    |
| `GET /audit`                                             | `manager`; `admin` without details; `tier1` and `tier2` get 403          |
| `GET /usage?from=&to=`                                   | `tier1` and `tier2` their own runs; `manager` and `admin` all            |
| `POST /sessions/:id/messages`                            | same visibility                                                          |
| `POST /sessions/:id/interactions`                        | same visibility; agent-routed events of the stored surface only          |
| `POST /runs/:id/cancel`, `.../retry`                     | same visibility                                                          |
| `POST /sessions/:id/actions`, `GET .../actions`          | same visibility; offers are read from the stored surface                 |
| `POST /sessions/:id/actions/decline`                     | same visibility; rejects a proposal nobody requested, starts no run      |
| `GET /approvals`, `POST /approvals/:approvalId/decision` | `tier2`, `manager`; `tier1` and `admin` get 403; never one's own request |
| `GET /policies`, `GET /policies/:versionId`              | any member                                                               |
| `GET /members`, `PATCH /members/:id`                     | `admin` only; never one's own role, never the last admin                 |

A mutating request under `/api`, sign-in and sign-out included, gets `403` unless its `Origin` is `APP_BASE_URL`; one without an `Origin` is refused too.

CSRF token (P7-S3): a mutating request with a session, sign-out included, also needs `x-csrf-token` equal to the `caselens-csrf` cookie (`__Host-caselens-csrf` with an `https` base) and valid for its session, or it gets `403` and nothing is stored. The token is issued at sign-in and by `GET /me` when missing, cleared at sign-out (`platform/auth/csrf.ts`). Hook order for a mutating request: `Origin` (`403`), `authenticate` (`401`), token (`403`), limiter (`429`), body (`400`). `src/csrf.test.ts` lists every mutating route; a new one fails it until it is listed. Integration tests send the token as the web does, read from the cookie (`browserHeaders` in `src/testing/integration.ts`; `Api.post` does it for you). Details: [ADR 0014 status note](../../docs/adr/0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s3-built-d1).

Agent runs: the `runs` feature drives them; `pnpm agent:run-fake <caseExternalRef> [scenario]` still works from the command line. A stale-run reaper starts with the API (`RUN_*` variables in `.env.example`), and so does the approval expiry sweep, once a minute. `AGENT_RUNNER` selects the fake (default) or SDK runner. Routes and the event stream: [ADR 0011](../../docs/adr/0011-sse-gateway.md).

Scripts: `pnpm dev` (tsx watch), `pnpm build` (tsup → `dist/main.js`, workspace packages bundled), `pnpm start`, `pnpm test` (unit, no database), `pnpm test:integration` (needs PostgreSQL), `pnpm db:migrate`, `pnpm db:seed`, `pnpm db:reset`, `pnpm typecheck`, `pnpm lint`.

Error codes are the stable lowercase strings in `ErrorCode` (`@caselens/contracts`): `bad_request`, `unauthenticated`, `forbidden`, `not_found`, `conflict`, `too_many_requests`, `validation_failed`, `internal_error`, `service_unavailable`, `action_denied`. `issues` appears on validation failures.

Design decisions: [ADR 0007](../../docs/adr/0007-phase-2-backend.md).

## Integration tests

`pnpm test:integration` runs at most 8 files at once (`vitest.integration.config.ts`), and each file's harness pool holds 5 connections (`HARNESS_POOL_SIZE` in `src/testing/integration.ts`). Only `events.int.test.ts` asks for 20, to run 40 appends truly at once. Worst case at one time: events 20, platform 10 (two harnesses), run-locks 9 (a second pool of 4), event-stream 7 (two listeners), failure-logging 6 (one admin connection) and three files of 5, which is 67 of PostgreSQL's 97 non-superuser connections (100 less 3 reserved). That leaves 30 for a running dev API (pool 10 and one listener) and tools. A test that needs a larger pool passes `maxConnections` to `createHarness` and is added to this sum. Production pools are unchanged.

The harness sets every rate limit to 100,000 through the same settings (`harnessRateLimits` in `src/testing/integration.ts`), so only a test about a limit meets one; it lowers the limits it is about and injects the clock (`rate-limits.int.test.ts`, `sign-in-limits.int.test.ts`). `platform/auth/better-auth-limiter.int.test.ts` opens a pool of 2.

`pnpm agent:smoke` prints a `provider failure:` line with the status, the provider's error type, the reason from `@caselens/agent`'s fixed list and the request id, never the provider's text.

`pnpm agent:smoke` and `pnpm agent:run-fake` start their run through the runs service with the same cost policy as the API (`runCostPolicy` in `src/runtime.ts`), so the run caps, the refusal without prices and the kill switch apply; they skip the HTTP rate limits. A refused start prints `run refused (<status> <code>): <message>` and exits `1`; with `AGENT_KILL_SWITCH=on` the smoke run calls no model and needs no key. `run-caps.int.test.ts` holds the caps, the kill switch and the unknown-cost tests.

## Security headers (P7-S4)

The first `onRequest` hook in `app.ts` sets `SECURITY_HEADERS` from `platform/http` on every answer, errors, `404` and `429` included: `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` and `Cache-Control: no-store`. The event stream copies them before `writeHead`, whose `cache-control: no-cache, no-transform` wins. Answers that Fastify sends before any hook (`503` while closing) carry none. `security-headers.int.test.ts` holds the table; `session-cookie.int.test.ts` the session cookie's attributes with an `https` and an `http` base.

## Rate limits

`src/platform/rate-limit` counts requests in process, behind the `CounterStore` interface, with fixed windows and at most 10,000 keys per limit (a new key is refused, never an older one evicted). A route declares its kind in its `config.rateLimit` (`runStarts`, `interactions`, `actionRequests`, `approvalDecisions`, `roleChanges`, `streamOpens`, `reads`, `signIn`) or `{ exempt: '<reason>' }`; `src/rate-limits.test.ts` fails when a mutating route has neither. The hook runs in `onRequest` right after `authenticate`, before the body is parsed. Sign-in limits itself in `platform/auth/http.ts`. The hook keeps its receipt on `request.rateLimitReceipt`; the interactions route gives back the hourly run-start charges (`RUN_START_HOURLY_LIMITS`) when a replay starts no run ([ADR 0014 amendment](../../docs/adr/0014-phase-7-security-observability.md#amendment-2026-12-23-interactions-count-against-the-run-start-budgets-p7-s5)). The table of limits and settings is in the [ADR 0014 status note](../../docs/adr/0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s2-built); the settings are in the [runbook](../../docs/runbook.md).
