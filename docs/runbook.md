# CaseLens runbook (local development, Phase 4)

## Prerequisites

- Node.js **26.13.x** (see `.node-version`; any 26.13+ < 27 satisfies `engines`).
- pnpm **12.23.0**. Any globally installed pnpm ≥ 9.7 switches itself to the version in `packageManager`. Node 26 doesn't bundle Corepack; if you prefer Corepack, run `npm i -g corepack && corepack enable`.
- Docker with Compose v2+ (for PostgreSQL).

## Environment

```sh
cp .env.example .env    # dummy local values; .env is git-ignored
```

- `docker compose` reads `POSTGRES_*` from `.env`.
- The API `dev`/`start`/`db:*`/`test:integration` scripts load `../../.env` via `--env-file-if-exists`. Values are validated in `apps/api/src/platform/config`, which is the only env reader.
- Phase 2 variables (dummy defaults are in `.env.example` only; the code has none):

| Variable             | Required by                           | Meaning                                                                                             |
| -------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | API, `db:seed`, integration tests     | Restricted application role (`caselens_app`). `db:migrate` creates it from this URL's user/password |
| `DATABASE_ADMIN_URL` | `db:migrate`, `db:reset`, integration | Owner role used for migrations and role bootstrap. Must name the same database                      |
| `BETTER_AUTH_SECRET` | API, `db:seed`                        | Better Auth signing secret, at least 32 characters                                                  |
| `APP_BASE_URL`       | API, `db:seed`                        | Public web origin: Better Auth base URL and the only trusted origin (CSRF origin check)             |
| `SEED_PASSWORD`      | `db:seed`, `db:reset`                 | Password for every seeded synthetic user (at least 12 characters)                                   |

- Next.js reads only `apps/web/.env*`. Set `CASELENS_API_ORIGIN` in your shell or in `apps/web/.env.local` if the API isn't at `http://127.0.0.1:4000`.

## Startup

```sh
pnpm install                 # frozen in CI: pnpm install --frozen-lockfile
pnpm db:up                   # waits until healthy
pnpm db:migrate              # migrations + app-role bootstrap (idempotent)
pnpm db:seed                 # synthetic data (idempotent)
pnpm dev                     # web http://127.0.0.1:3000 + api :4000 (Turborepo)
# or separately:
pnpm dev:api                 # http://127.0.0.1:4000/api/v1/healthz
pnpm dev:web                 # http://127.0.0.1:3000 (proxies /api/* to the API)
```

Health checks:

```sh
curl -i http://127.0.0.1:4000/api/v1/healthz  # liveness, direct
curl -i http://127.0.0.1:3000/api/v1/healthz  # liveness, through the web origin
curl -i http://127.0.0.1:4000/api/v1/readyz   # readiness: runs `select 1` against PostgreSQL
```

`healthz` returns `200 {"status":"ok"}` without touching the database. `readyz` returns `200 {"status":"ready"}`, or `503` with `{"error":{"code":"service_unavailable",...}}` when the database is unreachable or slower than 2 s. Both send an `x-request-id` header. The Phase 1 `/api/v1/health` route no longer exists.

`readyz` also answers `503` when the event feed (the `LISTEN` connection) has been down for more than 15 seconds. The feed reconnects by itself, and `readyz` is `200` again as soon as it listens. The log line `readiness check failed` says which one failed: `check` is `database` or `event-feed`.

### Follow one request or one run in the log

The API writes one JSON object per line to `stdout`; [the logging README](../apps/api/src/platform/logging/README.md) lists the fields. Every answer has an `x-request-id` header, and its value is the `requestId` of the lines.

1. **A request:** keep the lines with its `requestId`. The last one is `request completed`, with `route`, `status` and `durationMs`.
2. **The run it started:** the lines of the run have the same `requestId`, and a `runId`. A retry has the `requestId` of the retry, so search by `runId` to see every attempt.
3. **A case session:** keep the lines with its `sessionId`.
4. **Sweeps, the feed, start and shutdown:** no `requestId`; search by `component`, for example `run-reaper`, `approval-expiry` or `event-feed`.

With the output in a file, in PowerShell: `Select-String -Path api.log -SimpleMatch '"runId":"<id>"'`.

`LOG_LEVEL=debug` adds the start of every request and the successful health checks. No level writes case text, model text or the message of an error: take the ids from the line and read the case in the product. How long logs are kept, and sending them to a store, is Phase 8.

## Database: migrations, roles and seed

| Command           | What it does                                                                                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm db:migrate` | As `DATABASE_ADMIN_URL`: applies pending SQL from `packages/db/migrations`, then creates or updates the app role named in `DATABASE_URL` (password from the URL) and grants DML. `audit_log` gets `SELECT, INSERT` only. Safe to rerun.  |
| `pnpm db:seed`    | As `DATABASE_URL`: creates the synthetic users through Better Auth (hashed passwords), two organizations with memberships, 6 cases each and an active policy version. Skips anything that already exists. Refuses `NODE_ENV=production`. |
| `pnpm db:reset`   | **Destroys all local data**: creates the database if it is missing, drops the `public` and `drizzle` schemas, then migrates and seeds. Refuses `NODE_ENV=production`.                                                                    |

- Generate a new migration after changing `packages/db/src/*-schema.ts`: `pnpm --filter @caselens/db db:generate`. Commit the SQL and `meta/` files. Migrations are roll-forward only; never edit an applied one.
- The integration tests create and migrate a separate database, `caselens_test`, on the same server.
- To inspect the app role: `docker compose exec postgres psql -U caselens -d caselens -c "\du caselens_app"`.

## Signing in

Seeded users (all with `SEED_PASSWORD`, default `caselens-dev-password`):

| Organization (slug)                | Users                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| Harbor Goods (`harbor-goods`)      | `tier1@harbor.example`, `tier2@harbor.example`, `manager@harbor.example`, `admin@harbor.example` |
| Pine Street Supply (`pine-street`) | `admin@pine.example`, `tier1@pine.example`                                                       |

```sh
curl -i -c cl.cookies -H 'Origin: http://127.0.0.1:3000' -H 'Content-Type: application/json' \
  -d '{"email":"manager@harbor.example","password":"caselens-dev-password"}' \
  http://127.0.0.1:4000/api/v1/auth/sign-in/email
curl -b cl.cookies http://127.0.0.1:4000/api/v1/me
curl -b cl.cookies 'http://127.0.0.1:4000/api/v1/cases?limit=5'
```

A `POST` needs an `Origin` header equal to `APP_BASE_URL`; without it, or with another, the API answers `403 forbidden` (`Origin not allowed`). Public sign-up is disabled (404). `admin` users get `403 forbidden` on case routes by design (spec 3.5).

## Agent runs

Over HTTP (with a cookie from [Signing in](#signing-in); a `POST` carries `Origin` set to `APP_BASE_URL`):

```sh
curl -b cl.cookies -X POST -H 'Origin: http://127.0.0.1:3000' http://127.0.0.1:4000/api/v1/cases/<caseId>/session
curl -b cl.cookies -H 'Origin: http://127.0.0.1:3000' -H 'Content-Type: application/json' \
  -d '{"content":"Why is this case open?","clientMsgId":"<a new uuid>"}' \
  http://127.0.0.1:4000/api/v1/sessions/<sessionId>/messages
curl -b cl.cookies -N 'http://127.0.0.1:4000/api/v1/sessions/<sessionId>/events?after=0'
curl -b cl.cookies http://127.0.0.1:4000/api/v1/sessions/<sessionId>/snapshot
curl -b cl.cookies -X POST -H 'Origin: http://127.0.0.1:3000' http://127.0.0.1:4000/api/v1/runs/<runId>/cancel   # or .../retry
```

The stream ends when no run is active, and a request with nothing left to resume gets `204` ([ADR 0011](adr/0011-sse-gateway.md)).

In the browser: `pnpm db:migrate && pnpm db:seed && pnpm dev`, open `http://127.0.0.1:3000/sign-in` (use that host: the origin must equal `APP_BASE_URL`), pick a case and ask a question. Run `pnpm db:migrate` after pulling Phase 5: migration `0002` adds `runs.attempt`.

From the command line, against the seeded dev database (`pnpm db:migrate && pnpm db:seed` first):

```sh
pnpm agent:run-fake HG-1001            # happy path; prints the ordered events and the run record
pnpm agent:run-fake HG-1002 repair     # first surface invalid, repaired
pnpm agent:run-fake HG-1002 invalid    # repairs fail: fallback surface, run failed (surface_invalid)
pnpm agent:smoke [HG-1001]             # one case against a real provider; skipped without a key
```

Scenarios: `happy`, `repair`, `invalid`, `tool-failure`, `slow`, `stall`, `runaway`. `stall` waits for the wall-clock budget (120 s by default).

| Variable                                              | Meaning                                                                                                                                         |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENT_RUNNER`                                        | `fake` (default) or `sdk`. The API wires the runner from this value at start.                                                                   |
| `AGENT_PROVIDER`, `AGENT_MODEL`, `AGENT_API_KEY`      | Needed for `sdk` (and `agent:smoke`). The key is never logged or stored. Keep it in `.env` or the shell only.                                   |
| `AGENT_PRICE_INPUT_MICROS_PER_MTOK`, `..._OUTPUT_...` | Both or neither; required for `sdk`, or no run starts. See _Model prices_ below. The fake runner and the kill switch record a cost of 0.        |
| `AGENT_KILL_SWITCH`                                   | `off` (default) or `on`. With `on` no model is called; see _Kill switch_ below.                                                                 |
| `RUN_HEARTBEAT_INTERVAL_MS`, `RUN_STALE_AFTER_MS`     | A running run refreshes its heartbeat; the reaper marks a run interrupted when it is older than the stale threshold (at least 2x the interval). |
| `RUN_REAPER_INTERVAL_MS`                              | How often the reaper looks for stale runs. It also runs once at API start.                                                                      |
| `AGENT_FAKE_SCENARIOS`, `AGENT_FAKE_STEP_DELAY_MS`    | Test settings for the fake runner, e.g. `HG-1002=slow,HG-1003=stall`. The API refuses to start with either when `NODE_ENV=production`.          |

**Rate limits.** Thirteen `RATE_LIMIT_*` settings, each a number of requests per window from 1 to 1,000,000; the API refuses to start with any other value, and no value turns a limit off. Defaults and windows are in `.env.example` and the [ADR 0014 status note](adr/0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s2-built). A refused request is answered `429 too_many_requests` with `Retry-After` in seconds and does no work. The counts live in the API process: a restart empties them, and a second process would count separately. A refusal is logged as `rate limit refused a request` with the route, the limit's name, the request id and, after sign-in, the user and organization ids, at most 60 lines a minute (`suppressedBefore` counts the lines left out); sign-in refusals never log the email.

**Model prices.** `AGENT_PRICE_INPUT_MICROS_PER_MTOK` and `AGENT_PRICE_OUTPUT_MICROS_PER_MTOK` are always in US dollars: whole micro-units (millionths) of a dollar per million tokens ([ADR 0014 amendment](adr/0014-phase-7-security-observability.md#amendment-2026-12-27-model-prices-are-in-us-dollars-b121)). Nothing checks or converts a price in another currency, so convert it first; `cost_micros`, the usage screen, which writes "USD", and the monthly ceiling are in the same unit. At 2 and 10 US dollars per million tokens, write `2000000` and `10000000`; a run of 53,111 input and 2,183 output tokens then records `128052`, 0.128052 dollars. Input counts the cached tokens the provider reports (CaseLens sends no cache markers today) and output counts thinking tokens; the cost is computed in integers and rounded half up to a whole micro-unit. With `AGENT_RUNNER=sdk` and no prices, the API starts, logs `run starts refused: AGENT_RUNNER=sdk needs AGENT_PRICE_INPUT_MICROS_PER_MTOK and AGENT_PRICE_OUTPUT_MICROS_PER_MTOK …` once, and answers every run start `503 service_unavailable` with a log line `run start refused: …` (`reason: prices_not_set`). Prices are read at start: change them, then restart.

**Cost caps.** Each organization has a daily run cap and a monthly spend ceiling in `organization_settings` (`daily_run_cap`, default 200; `monthly_spend_ceiling_micros`, default 50,000,000, in the unit of the prices). An organization without a settings row gets the same defaults. A run start (message, interaction or retry) checks both under the organization's lock: the runs started this UTC day, whatever their result, and the `cost_micros` of runs started this UTC month, where a run without a cost counts as zero (the log line names how many with `uncostedRunsThisMonth` or `uncostedRuns`). At either cap the start is answered `429 too_many_requests` with `Retry-After` until the next UTC day or month and stores nothing; it is logged as `run start refused: an organization cap is reached` with the cap's name, at most 60 lines a minute. A replay of a request already answered returns its run. A retry is checked but does not add to the day's count, because it continues its run. The ceiling is checked at the start only, so runs already running can pass it by their own limits. There is no screen for the caps; an operator changes them with SQL through `DATABASE_ADMIN_URL` (the application role has the same table rights, but no route or script writes these columns):

```sql
-- One organization; 0 stops every start. Negative values are refused by a check constraint.
insert into organization_settings (organization_id, run_max_steps, run_max_tool_calls,
  run_max_output_tokens, run_timeout_ms, repair_attempts, retention_days,
  daily_run_cap, monthly_spend_ceiling_micros)
values ('<organizationId>', 12, 20, 8000, 120000, 2, 30, 100, 20000000)
on conflict (organization_id) do update
  set daily_run_cap = excluded.daily_run_cap,
      monthly_spend_ceiling_micros = excluded.monthly_spend_ceiling_micros;
-- What the check sees today and this month (UTC):
select count(*) as runs_today from runs
  where organization_id = '<organizationId>' and started_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
select coalesce(sum(cost_micros), 0) as spent, count(*) - count(cost_micros) as uncosted from runs
  where organization_id = '<organizationId>' and started_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
```

The next start reads the new values; no restart is needed. The insert's other columns are the defaults of the run budgets; with a row already there only the two caps change.

**Input budget and reservations (P7-S7a).** This replaces "The ceiling is checked at the start only, so runs already running can pass it by their own limits" above. `organization_settings.run_max_input_tokens` (default 200,000, more than 0) limits the input tokens of one attempt of a run; a request that would clearly pass it is not sent, and the run ends `failed budget_exceeded`. At a run start every active run counts with the most it can still cost, and the new run must fit beside them. When a run ends, its recorded cost counts instead. At 2 and 10 dollars per million tokens one run reserves 559,990 micro-units (0.56 dollars), so the default ceiling allows 89 active runs, and a ceiling below 559,990 lets no run of the real model start. A start that only other active runs hold back is refused with `reason: other_runs_active` in the answer and the log line, and `Retry-After` is 30 seconds. What can still pass the ceiling is in the [ADR 0014 status note](adr/0014-phase-7-security-observability.md#status-note-2027-01-01-p7-s7a-built-and-a-correction-of-the-overshoot-above).

- **A start is refused although less than the ceiling was spent:** look at the line `run start refused: an organization cap is reached`. With `reservingRuns`, other active runs hold a part of the ceiling; a place is free as soon as one of them ends. The message on the page and `Retry-After` still name the next month (backlog B153).
- **A run whose process is gone** holds its part until the reaper marks it `interrupted`, with the default settings about 45 seconds after its last heartbeat.
- **Order of an update:** stop the API, run `pnpm db:migrate`, then start the new API. The new API reads the new column with every read of the settings, so on a database without it no run starts and no approval is requested.

```sql
-- The input budget of one organization that has a settings row:
update organization_settings set run_max_input_tokens = 300000 where organization_id = '<organizationId>';
-- The active runs, which the check counts with their worst case:
select id, status, attempt, cost_micros, budgets ->> 'maxInputTokens' as max_input_tokens from runs
  where organization_id = '<organizationId>'
    and status in ('queued', 'gathering', 'analyzing', 'composing', 'validating');
```

**Kill switch.** `AGENT_KILL_SWITCH=on` turns every model call off. The API starts without `AGENT_MODEL` or `AGENT_API_KEY` and logs `kill switch on (AGENT_KILL_SWITCH=on): …` once at start. A run still starts and counts toward the daily cap: it enters `gathering`, says in the run's text and in an agent message that the view was made from the case facts without the AI model, publishes the template fallback and ends `awaiting_user` with 0 tokens and a cost of 0. No request leaves for the provider. `pnpm agent:smoke` honours it too. The setting is read at start: change it in `.env`, then restart. The restart is a graceful shutdown, so runs active at that moment end `interrupted`; a retry after the restart runs under the new setting (with the switch on, it publishes the fallback).

**Interrupted runs.** After an API crash the reaper marks the run `interrupted` (event `run.error {interrupted}`) once its heartbeat is stale; a graceful shutdown does it at once. A run holds the session's single active slot until it ends or is interrupted. Retry (`POST /runs/:id/retry`) resumes an interrupted run from `gathering` and keeps the datasets already stored. To inspect, query `runs` where `status = 'interrupted'`. The API must be started after `pnpm db:migrate` (the reaper reads `runs`).

## Shutdown

- Ctrl+C on `pnpm dev` stops both apps.
- The API handles SIGINT and SIGTERM. It refuses new requests, interrupts active runs, sends open event streams their last events and ends them, drains in-flight requests, runs shutdown hooks in reverse order, then exits 0. It exits 1 on hook failure or after `SHUTDOWN_TIMEOUT_MS` (default 10s). A second Ctrl+C forces exit.
- Unhandled rejections and uncaught exceptions are logged as `fatal` and trigger a graceful shutdown with exit code 1.

## PostgreSQL lifecycle

| Command                                                     | Effect                                                                                                       |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm db:up`                                                | `docker compose up -d --wait postgres` — starts `postgres:18-alpine`, waits for the `pg_isready` healthcheck |
| `pnpm db:logs`                                              | Follows the container logs                                                                                   |
| `pnpm db:down`                                              | Stops and removes the container. **Data is kept** in the named volume `caselens_postgres-data`.              |
| `docker compose down -v`                                    | **Destroys the volume and all local data.**                                                                  |
| `docker compose exec postgres psql -U caselens -d caselens` | Opens a SQL shell                                                                                            |

The port is bound to `127.0.0.1:${POSTGRES_PORT:-5432}` only.

## Verify everything (same order as CI)

```sh
pnpm install --frozen-lockfile
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries
pnpm db:up && pnpm db:migrate && pnpm test:integration   # needs Docker
pnpm build
pnpm e2e:install-browsers    # once per machine
pnpm test:e2e                # dev servers on :3000/:4000 (reused if running) plus a fresh build on :3100, :4100, :4101
```

## Troubleshooting

| Symptom                                                     | Cause / fix                                                                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EADDRINUSE :4000` / `:3000`                                | Another process holds the port. Find it: `netstat -ano \| findstr :4000` (Windows) or `lsof -i :4000` (macOS/Linux). Stop it, or set `API_PORT` / `CASELENS_API_ORIGIN` consistently. |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Another Postgres is running. Set `POSTGRES_PORT=55432` in `.env`, change the port in **both** `DATABASE_URL` and `DATABASE_ADMIN_URL`, then rerun `pnpm db:up`.                       |
| `Invalid API configuration: ... API_PORT` on start          | A bad env value. The message names each invalid variable; fix `.env` or your shell.                                                                                                   |
| `ERR_PNPM_UNSUPPORTED_ENGINE` / wrong pnpm version          | Use Node 26.13+ and let pnpm switch to 12.23.0 (`pnpm -v` inside the repo should print `12.23.0`).                                                                                    |
| `ERR_PNPM_OUTDATED_LOCKFILE` with `--frozen-lockfile`       | `package.json` changed without updating the lockfile. Run `pnpm install` and commit `pnpm-lock.yaml`.                                                                                 |
| `ERR_PNPM_IGNORED_BUILDS`                                   | A new dependency wants to run install scripts. Review it, then `pnpm approve <pkg>` (writes `allowBuilds` in `pnpm-workspace.yaml`).                                                  |
| A fresh release is rejected (`minimumReleaseAge`)           | Intentional supply-chain gate. Pin the previous release or wait. Don't add exclusions casually.                                                                                       |
| Docker errors (`cannot connect to the Docker daemon`)       | Start Docker Desktop or the daemon. `db:*`, `test:integration` and `readyz` on a running API need it.                                                                                 |
| `Invalid API configuration: ... DATABASE_URL` (or others)   | Phase 2 variables are required. Copy them from `.env.example` into `.env`.                                                                                                            |
| `DATABASE_ADMIN_URL is required for this command`           | `db:migrate`, `db:reset` and `test:integration` need the owner URL in `.env`.                                                                                                         |
| `password authentication failed for user "caselens_app"`    | The app role doesn't exist yet or has an old password. Run `pnpm db:migrate`, which creates or updates it from `DATABASE_URL`.                                                        |
| `permission denied for table audit_log` (code `42501`)      | Expected for `UPDATE`/`DELETE`/`TRUNCATE` as the app role: the audit log is append-only. Run maintenance as the owner (`DATABASE_ADMIN_URL`).                                         |
| `permission denied for table <new table>`                   | A migration added a table after the last role bootstrap. Rerun `pnpm db:migrate` to re-grant.                                                                                         |
| `readyz` returns 503 but `healthz` is 200                   | PostgreSQL is down or unreachable from the API. Check `pnpm db:logs` and `DATABASE_URL` (host, port, `POSTGRES_PORT`).                                                                |
| Sign-in or a `POST` returns `403 Origin not allowed`        | The request's `Origin` is missing or doesn't match `APP_BASE_URL`. Browsers set it; with curl pass `-H 'Origin: http://127.0.0.1:3000'`.                                              |
| `/api/v1/me` returns 401 after a successful sign-in         | No active organization (the user has no membership or several), or the membership role isn't exactly one of `tier1`, `tier2`, `manager`, `admin`.                                     |
| Playwright: `Executable doesn't exist`                      | Run `pnpm e2e:install-browsers`. On Linux CI use `pnpm e2e:install-browsers --with-deps`.                                                                                             |
| `/api/*` through :3000 returns 500 or ECONNREFUSED          | The API isn't running, or `CASELENS_API_ORIGIN` points elsewhere. The rewrite list is computed when `next dev`/`next build` **starts**, so restart the web app after changing it.     |
| Next warns "Blocked cross-origin request to /_next/hmr"     | You're using a host other than `localhost`/`127.0.0.1`. Add it to `allowedDevOrigins` in `apps/web/next.config.ts`.                                                                   |
| Stale Turborepo results                                     | `pnpm clean` then rerun, or `pnpm <task> --force`.                                                                                                                                    |

## Recovery

1. `pnpm clean` (removes `dist`, `.next`, `.turbo`, `coverage`).
2. Delete every `node_modules` and run `pnpm install --frozen-lockfile`.
3. Database reset (destroys local data): `pnpm db:reset`. For a completely fresh server, roles included: `docker compose down -v && pnpm db:up && pnpm db:migrate && pnpm db:seed`.
