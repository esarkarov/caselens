# CaseLens

Agentic case-resolution workspace for support teams. An AI agent investigates a support case with read-only tools, then assembles the screen from a closed, versioned catalog of components (evidence, policy citations, recommended resolution, reply draft).

> **The agent proposes. A human approves. The server executes.**

**Status: Phase 1 — foundation only.** This repository contains the monorepo, tooling, boundaries, CI and the results of the technical spikes. No product features exist yet: no auth, domain model, agent, catalog or renderer.

## Architecture

A modular monolith: **one** Next.js app, **one** Fastify API and **one** PostgreSQL database. There are no microservices, queues, caches, GraphQL, tRPC or WebSockets. The backend is organised as vertical feature slices with ports and adapters (`AuthPort`, `AgentRunner`, `CaseDataPort`, `ActionExecutorPort`, `DatasetPort`, `SurfacePort`, `PolicyPort`). Rendering is deterministic: the model never emits React/HTML/JSX, and its output is validated on the server and again on the client.

The web app is served at `/` and the API at `/api` on the same origin. In development, Next.js rewrites `/api/*` to the API ([ADR 0006](docs/adr/0006-sse-same-origin.md)).

### Dependency graph (enforced by `pnpm check:boundaries`)

```text
apps/web  ──► renderer ──► catalog ──► contracts ──► zod
   │  └─────────────────────► contracts
   └─ (type-only) ──► catalog
apps/api  ──► agent ──► catalog, contracts      (only agent imports the AI SDK)
          ──► db ──► contracts                  (only db imports Drizzle)
          ──► fixtures ──► contracts
          ──► catalog, contracts
evals     ──► agent, catalog, fixtures, contracts
config    ──  tooling presets only
tests/*   ──  drive running apps; never import app/package source
```

Full rules: [ADR 0002](docs/adr/0002-package-boundaries.md). Tool choice: [ADR 0003](docs/adr/0003-boundary-enforcement.md).

## Stack (exact versions)

| Area              | Versions                                                                                                                                                                                                                                                                                            |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime / tooling | Node.js 26.13.1 LTS (`.node-version`), pnpm 12.23.0, Turborepo 2.11.13, TypeScript **6.0.3**                                                                                                                                                                                                        |
| Web               | Next.js 16.4.6 (App Router, Turbopack), React 19.3.1, Tailwind CSS 4.3.5 (`@tailwindcss/postcss`), Radix UI (`radix-ui` 1.8.1, installed, unused), TanStack Query 5.108.4                                                                                                                           |
| API               | Fastify 5.12.8, Pino 10.4.0, Zod 4.6.7, tsx 4.23.15 (dev), tsup 9.0.0 (build)                                                                                                                                                                                                                       |
| Agent / data      | Vercel AI SDK `ai` **7.0.183**, Drizzle ORM 0.45.4 + drizzle-kit 0.31.11 (no schema yet), PostgreSQL 18 (`postgres:18-alpine`)                                                                                                                                                                      |
| Quality           | Vitest 5.1.2 (+ coverage-v8), Testing Library (react 16.3.3, dom 10.4.2, jest-dom 8.0.0), jsdom 31.0.1, Playwright 1.65.1, @axe-core/playwright 4.14.1, ESLint 10.16.0 + typescript-eslint 8.74.0 + @next/eslint-plugin-next 16.4.6 + react-hooks 7.1.1, Prettier 3.10.1, dependency-cruiser 18.9.0 |

Deviations from `latest` (TypeScript 6 not 7, `ai` 7.0.183, Postgres 18, no `eslint-config-next`) are explained in [ADR 0004](docs/adr/0004-runtime-and-versions.md) and [Spike A](docs/spikes/a-dependency-compatibility.md). Better Auth and OpenTelemetry are **not** installed yet (spike only / deferred).

## Repository structure

```text
apps/
  web/            Next.js: src/app (routes), src/features/* (README slices), src/shared/{ui,api-client,lib}
  api/            Fastify: src/main.ts, src/app.ts, src/server.ts, src/platform/*, src/features/* (README slices)
packages/
  contracts/ catalog/ renderer/ agent/ db/ fixtures/ evals/   shells exporting PACKAGE_NAME
  config/         shared tsconfig / ESLint / Prettier / Vitest presets
tests/
  e2e/            Playwright smoke + axe
  repo/           root-script wiring tests + boundary-checker tests
scripts/check-boundaries.mjs   dependency-cruiser + env-access checker
docs/adr/ docs/spikes/ docs/threat-model.md docs/runbook.md
.github/workflows/ci.yml
```

## Getting started

Prerequisites: Node.js 26.13+ (< 27), pnpm (any version ≥ 9.7 switches itself to 12.23.0; Node 26 doesn't bundle Corepack), and Docker for PostgreSQL.

```sh
cp .env.example .env          # dummy local values, documented inline
pnpm install
pnpm db:up                    # optional in Phase 1
pnpm dev                      # web http://127.0.0.1:3000, api http://127.0.0.1:4000
```

Run the apps independently with `pnpm dev:api` and `pnpm dev:web`. Check that they're up:

```sh
curl -i http://127.0.0.1:4000/api/v1/health   # direct
curl -i http://127.0.0.1:3000/api/v1/health   # via the web origin
```

More detail, including shutdown, ports and troubleshooting: [docs/runbook.md](docs/runbook.md).

## Root scripts

| Script                                       | What it does                                                                                         |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `dev:web` / `dev:api`           | Start both apps / only web (:3000) / only API (:4000, tsx watch, loads `.env`)                       |
| `pnpm build`                                 | `turbo run build`: `next build` + `tsup` (workspace packages bundled into `apps/api/dist/main.js`)   |
| `pnpm lint`                                  | ESLint in every package plus root tooling files (`lint:root`)                                        |
| `pnpm typecheck`                             | `tsc --noEmit` everywhere (web runs `next typegen` first) plus root tooling (`typecheck:root`)       |
| `pnpm test` / `test:watch` / `test:coverage` | Vitest per package via Turborepo / all projects in watch mode / with v8 coverage (no thresholds yet) |
| `pnpm test:e2e`                              | Playwright smoke (starts both dev servers, or reuses running ones locally)                           |
| `pnpm e2e:install-browsers`                  | Downloads Chromium for Playwright (add `--with-deps` on Linux CI)                                    |
| `pnpm format` / `format:check`               | Prettier write / check                                                                               |
| `pnpm check:boundaries`                      | Architecture rules (dependency-cruiser + env-access ESLint rule)                                     |
| `pnpm clean`                                 | Removes build outputs and caches                                                                     |
| `pnpm db:up` / `db:down` / `db:logs`         | Compose wrappers for PostgreSQL (data persists in the `caselens_postgres-data` volume)               |

`pnpm install` is the install command. There's intentionally no `install` script, because that name is an npm lifecycle hook.

## Tests

- **Unit / smoke (Vitest):**
  - Every package's public export and its workspace dependencies resolve.
  - The web placeholder page renders (React Testing Library), and `apiFetch` targets `/api/v1`.
  - API: `buildApp` construction, health, request-id propagation, error envelope, config fail-fast, log redaction, and the startup/shutdown lifecycle including signals.
  - Root script wiring (Turborepo dry run).
  - The boundary checker, run against generated violation fixtures.
- **End-to-end (Playwright, Chromium):** the placeholder page, `/api/v1/health` through the web origin, and an axe accessibility scan.

## Boundaries

`pnpm check:boundaries` fails on, among other things:

- an AI SDK import outside `packages/agent`
- a Drizzle import outside `packages/db`
- env access outside `apps/api/src/platform/config`
- `web` importing `api`, `agent` or `db`
- `agent` importing `db` or Fastify
- cross-feature imports other than through another feature's `index.ts`
- deep or relative cross-package imports
- cycles
- undeclared dependencies

The rules are in `.dependency-cruiser.cjs` and `packages/config/eslint/index.js`. Evidence that they work: [Spike E](docs/spikes/e-boundaries.md).

## Adding things

- **A package:** create `packages/<name>/` with `package.json` (`@caselens/<name>`, `private`, `type: module`, exact versions, `exports: { ".": "./src/index.ts" }`, scripts `typecheck lint test clean`), a `tsconfig.json` extending `@caselens/config/tsconfig/*.json`, a `vitest.config.ts` using `@caselens/config/vitest`, and `src/index.ts`. Add it to `ALLOWED_WORKSPACE_DEPS` in `.dependency-cruiser.cjs` (and to the ADR 0002 graph), then run `pnpm install`.
- **An API feature:** fill `apps/api/src/features/<slice>/` with `index.ts` (public service), `routes.ts`, `service.ts`, `repository.ts`, `schema.ts` and colocated tests, and register its routes in `src/app.ts`. Other slices may import only its `index.ts`.
- **A web feature:** add `apps/web/src/features/<slice>/` with kebab-case files and PascalCase component exports. Routes stay in `src/app/`.

## Documentation

- ADRs: [0001 monorepo](docs/adr/0001-monorepo-layout.md), [0002 boundaries & package strategy](docs/adr/0002-package-boundaries.md), [0003 boundary tool](docs/adr/0003-boundary-enforcement.md), [0004 versions](docs/adr/0004-runtime-and-versions.md), [0005 auth](docs/adr/0005-auth-integration.md), [0006 SSE / same-origin](docs/adr/0006-sse-same-origin.md)
- Spikes: [docs/spikes/](docs/spikes/README.md)
- [Threat model (outline, incomplete)](docs/threat-model.md)
- [Runbook](docs/runbook.md)
- Source spec: [`docs/CaseLens Product Requirements and Technical Architecture.pdf`](docs/CaseLens%20Product%20Requirements%20and%20Technical%20Architecture.pdf). Phase 1 health check: the brief asked for `GET /api/v1/health`, while spec 8.3 lists `GET /healthz` (liveness) and `GET /readyz` (readiness including the database). Reconcile in Phase 2, when readiness is added.
