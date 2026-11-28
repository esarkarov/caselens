# CaseLens runbook (local development, Phase 1)

## Prerequisites

- Node.js **26.13.x** (see `.node-version`; any 26.13+ < 27 satisfies `engines`).
- pnpm **12.23.0**. Any globally installed pnpm ≥ 9.7 switches itself to the version in `packageManager`. Node 26 doesn't bundle Corepack; if you prefer Corepack, run `npm i -g corepack && corepack enable`.
- Docker with Compose v2+ (for PostgreSQL).

## Environment

```sh
cp .env.example .env    # dummy local values; .env is git-ignored
```

- `docker compose` reads `POSTGRES_*` from `.env`.
- The API `dev`/`start` scripts load `../../.env` via `node --env-file-if-exists`. Values are validated in `apps/api/src/platform/config`.
- Next.js reads only `apps/web/.env*`. Set `CASELENS_API_ORIGIN` in your shell or in `apps/web/.env.local` if the API isn't at `http://127.0.0.1:4000`.

## Startup

```sh
pnpm install                 # frozen in CI: pnpm install --frozen-lockfile
pnpm db:up                   # optional in Phase 1 (nothing uses the DB yet); waits until healthy
pnpm dev                     # web :3000 + api :4000 (Turborepo)
# or separately:
pnpm dev:api                 # http://127.0.0.1:4000/api/v1/health
pnpm dev:web                 # http://127.0.0.1:3000 (proxies /api/* to the API)
```

Health checks:

```sh
curl -i http://127.0.0.1:4000/api/v1/health   # direct
curl -i http://127.0.0.1:3000/api/v1/health   # through the web origin
```

Both return `200 {"status":"ok"}` with an `x-request-id` header.

## Shutdown

- Ctrl+C on `pnpm dev` stops both apps.
- The API handles SIGINT and SIGTERM. It stops accepting connections, drains in-flight requests, runs shutdown hooks in reverse order, then exits 0. It exits 1 on hook failure or after `SHUTDOWN_TIMEOUT_MS` (default 10s). A second Ctrl+C forces exit.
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
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test && pnpm check:boundaries && pnpm build
pnpm e2e:install-browsers    # once per machine
pnpm test:e2e                # starts both dev servers (or reuses running ones locally)
```

## Troubleshooting

| Symptom                                                     | Cause / fix                                                                                                                                                                           |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EADDRINUSE :4000` / `:3000`                                | Another process holds the port. Find it: `netstat -ano \| findstr :4000` (Windows) or `lsof -i :4000` (macOS/Linux). Stop it, or set `API_PORT` / `CASELENS_API_ORIGIN` consistently. |
| `Bind for 127.0.0.1:5432 failed: port is already allocated` | Another Postgres is running. Set `POSTGRES_PORT=55432` in `.env` and rerun `pnpm db:up`.                                                                                              |
| `Invalid API configuration: ... API_PORT` on start          | A bad env value. The message names each invalid variable; fix `.env` or your shell.                                                                                                   |
| `ERR_PNPM_UNSUPPORTED_ENGINE` / wrong pnpm version          | Use Node 26.13+ and let pnpm switch to 12.23.0 (`pnpm -v` inside the repo should print `12.23.0`).                                                                                    |
| `ERR_PNPM_OUTDATED_LOCKFILE` with `--frozen-lockfile`       | `package.json` changed without updating the lockfile. Run `pnpm install` and commit `pnpm-lock.yaml`.                                                                                 |
| `ERR_PNPM_IGNORED_BUILDS`                                   | A new dependency wants to run install scripts. Review it, then `pnpm approve <pkg>` (writes `allowBuilds` in `pnpm-workspace.yaml`).                                                  |
| A fresh release is rejected (`minimumReleaseAge`)           | Intentional supply-chain gate. Pin the previous release or wait. Don't add exclusions casually.                                                                                       |
| Docker errors (`cannot connect to the Docker daemon`)       | Start Docker Desktop or the daemon. Only `db:*` and the Postgres-backed spikes need it.                                                                                               |
| Playwright: `Executable doesn't exist`                      | Run `pnpm e2e:install-browsers`. On Linux CI use `pnpm e2e:install-browsers --with-deps`.                                                                                             |
| `/api/*` through :3000 returns 500 or ECONNREFUSED          | The API isn't running, or `CASELENS_API_ORIGIN` points elsewhere. The rewrite list is computed when `next dev`/`next build` **starts**, so restart the web app after changing it.     |
| Next warns "Blocked cross-origin request to /_next/hmr"     | You're using a host other than `localhost`/`127.0.0.1`. Add it to `allowedDevOrigins` in `apps/web/next.config.ts`.                                                                   |
| Stale Turborepo results                                     | `pnpm clean` then rerun, or `pnpm <task> --force`.                                                                                                                                    |

## Recovery

1. `pnpm clean` (removes `dist`, `.next`, `.turbo`, `coverage`).
2. Delete every `node_modules` and run `pnpm install --frozen-lockfile`.
3. Database reset (destroys local data): `docker compose down -v && pnpm db:up`.
