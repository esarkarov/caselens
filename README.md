# CaseLens

Agentic case-resolution workspace for support teams. An AI agent investigates a support case with read-only tools, then assembles the screen from a closed, versioned catalog of components (evidence, policy citations, recommended resolution, reply draft).

> **The agent proposes. A human approves. The server executes.**

**Status: Phase 5 — agent-to-UI communication.** On top of the Phase 2 backend (PostgreSQL, Better Auth with four roles, tenant-isolated cases, policies, sessions, event log, datasets, audit writer; [ADR 0007](docs/adr/0007-phase-2-backend.md)), the surface contracts, the 16-component catalog and the browser renderer are in place ([ADR 0008](docs/adr/0008-generative-ui-runtime.md)). Phase 4 adds the agent: ports and tools, a deterministic fake runner and an AI SDK runner (Anthropic provider), the run orchestrator (phase machine, budgets, repair loop with a fallback surface, cancel, retry, stale-run recovery) and the surfaces service ([ADR 0010](docs/adr/0010-agent-integration.md)). Phase 5 connects it to the browser: session, snapshot, message, cancel and retry routes, a resumable server-sent event stream ([ADR 0011](docs/adr/0011-sse-gateway.md)), and a sign-in page, case list and case workspace that start, watch, cancel and retry runs live ([ADR 0012](docs/adr/0012-browser-session-stream.md)). Approvals and actions are Phase 6.

## Architecture

A modular monolith: **one** Next.js app, **one** Fastify API and **one** PostgreSQL database. There are no microservices, queues, caches, GraphQL, tRPC or WebSockets. The backend is organised as vertical feature slices with ports and adapters (`AuthPort`, `AgentRunner`, `CaseDataPort`, `ActionExecutorPort`, `DatasetPort`, `SurfacePort`, `PolicyPort`). Rendering is deterministic: the model never emits React/HTML/JSX, and its output is validated on the server and again on the client.

The web app is served at `/` and the API at `/api` on the same origin. In development, Next.js rewrites `/api/*` to the API ([ADR 0006](docs/adr/0006-sse-same-origin.md)).

### Dependency graph (enforced by `pnpm check:boundaries`)

```text
apps/web  ──► renderer ──► catalog ──► contracts ──► zod
   │  └─────────────────────► contracts
   └─ (type-only) ──► catalog
apps/api  ──► agent ──► catalog, contracts      (only agent imports the AI SDK)
          ──► db ──► contracts                  (only db imports Drizzle and pg)
          ──► fixtures ──► contracts
          ──► catalog, contracts
evals     ──► agent, catalog, fixtures, contracts
config    ──  tooling presets only
tests/*   ──  drive running apps; never import app/package source
```

Full rules: [ADR 0002](docs/adr/0002-package-boundaries.md). Tool choice: [ADR 0003](docs/adr/0003-boundary-enforcement.md).

## Stack (exact versions)

| Area              | Versions                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Runtime / tooling | Node.js 26.13.1 LTS (`.node-version`), pnpm 12.23.0, Turborepo 2.11.17, TypeScript **6.0.3**                                                                                                                                                                                                                                                                 |
| Web               | Next.js 16.5.3 (App Router, Turbopack), React 19.3.1, Tailwind CSS 4.3.5 (`@tailwindcss/postcss`), Radix UI (`radix-ui` 1.9.1, Tabs in `packages/renderer`), TanStack Query 5.108.9, axios 1.23.0                                                                                                                                                            |
| API               | Fastify 5.12.10, Pino 10.4.0, Zod 4.6.7, tsx 4.23.16 (dev), tsup 9.0.0 (build)                                                                                                                                                                                                                                                                               |
| Agent / data      | Vercel AI SDK `ai` **7.1.17** + `@ai-sdk/anthropic` **4.0.125**, Drizzle ORM 0.45.4 + drizzle-kit 0.31.11, `pg` 8.23.1, Better Auth 1.7.31 (email + password, organization plugin), PostgreSQL 18 (`postgres:18-alpine`)                                                                                                                                     |
| Quality           | Vitest 5.1.2 (+ coverage-v8), Testing Library (react 16.3.3, dom 10.4.2, jest-dom 8.0.0, user-event 14.6.15), axe-core 4.14.1, jsdom 31.3.0, Playwright 1.66.1, @axe-core/playwright 4.14.1, ESLint 10.17.0 + typescript-eslint 8.77.0 + @next/eslint-plugin-next 16.5.3 + react-hooks 7.1.1, Prettier 3.10.3, dependency-cruiser 18.9.1, lint-staged 17.7.1 |

Deviations from `latest` (TypeScript 6 not 7, `ai` behind the release-age gate, Postgres 18, no `eslint-config-next`) are explained in [ADR 0004](docs/adr/0004-runtime-and-versions.md) and [Spike A](docs/spikes/a-dependency-compatibility.md). Phase 2 dependency notes are in [ADR 0007](docs/adr/0007-phase-2-backend.md). OpenTelemetry is **not** installed yet.

## Repository structure

```text
apps/
  web/            Next.js: src/app (routes), src/features/* (README slices), src/shared/{api-client,constants,hooks,models,sse,ui,utils}
  api/            Fastify: src/main.ts, src/app.ts, src/server.ts, src/platform/*, src/features/*, src/scripts (db:*), src/testing
packages/
  contracts/      Zod schemas (ids, roles, errors, paging, cases, policy, datasets, settings)
  db/             Drizzle schema, SQL migrations, client factory, migrator, app-role bootstrap
  fixtures/       synthetic organizations, users, cases and policies
  catalog/        the 17 component definitions, validateSurface, applyPatch, fallback surface, JSON Schema snapshots
  renderer/       surface store, type@version registry, SurfaceRenderer, the 17 React components
  agent/          AgentRunner, ports, toolbox, fake and AI SDK runners, prompts (the only AI SDK importer)
  evals/          shell exporting PACKAGE_NAME
  config/         shared tsconfig / ESLint / Prettier / Vitest presets
tests/
  e2e/            Playwright smoke, run, journey, page-policy and design-system tests
  repo/           root-script wiring tests + boundary-checker tests
scripts/check-boundaries.mjs   dependency-cruiser + env-access checker
docs/adr/ docs/spikes/ docs/threat-model.md docs/runbook.md docs/ci-cd.md
.github/workflows/ci.yml       verify → e2e → "CI result" (the required check)
.github/workflows/audit.yml    pnpm audit: weekly, on lockfile changes and on pull requests
.github/dependabot.yml         weekly npm, GitHub Actions and docker-compose version updates
```

## Getting started

Prerequisites: Node.js 26.13+ (< 27), pnpm (any version ≥ 9.7 switches itself to 12.23.0; Node 26 doesn't bundle Corepack), and Docker for PostgreSQL.

```sh
cp .env.example .env          # dummy local values, documented inline
pnpm install
pnpm db:up                    # PostgreSQL in Docker
pnpm db:migrate               # migrations + restricted app role
pnpm db:seed                  # two synthetic organizations, users, cases, policies
pnpm dev                      # web http://127.0.0.1:3000, api http://127.0.0.1:4000
```

Run the apps independently with `pnpm dev:api` and `pnpm dev:web`. Check that they're up:

```sh
curl -i http://127.0.0.1:4000/api/v1/healthz  # liveness, direct
curl -i http://127.0.0.1:3000/api/v1/healthz  # liveness, via the web origin
curl -i http://127.0.0.1:4000/api/v1/readyz   # readiness (the database and the event feed; 503 when one is down)
```

Seeded users (password = `SEED_PASSWORD`, default `caselens-dev-password`): `tier1@harbor.example`, `tier2@harbor.example`, `manager@harbor.example`, `admin@harbor.example` (organization _Harbor Goods_), and `admin@pine.example`, `tier1@pine.example` (_Pine Street Supply_). Sign in with `POST /api/v1/auth/sign-in/email`. The [runbook](docs/runbook.md#signing-in) has a curl example.

The `AGENT_PRICE_*` settings, the model prices a run's cost is computed from, are always in US dollars, and the usage page shows costs in USD ([runbook](docs/runbook.md#agent-runs)).

More detail, including shutdown, ports and troubleshooting: [docs/runbook.md](docs/runbook.md).

## Root scripts

Hooks, commit messages and secret scanning are described in the [development guide](docs/development.md).

| Script                                       | What it does                                                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `pnpm dev` / `dev:web` / `dev:api`           | Start both apps / only web (:3000) / only API (:4000, tsx watch, loads `.env`)                             |
| `pnpm build`                                 | `turbo run build`: `next build` + `tsup` (workspace packages bundled into `apps/api/dist/main.js`)         |
| `pnpm lint`                                  | ESLint in every package plus root tooling files (`lint:root`)                                              |
| `pnpm lint:fix`                              | The same lint run with `--fix`, bypassing the Turborepo cache                                              |
| `pnpm typecheck`                             | `tsc --noEmit` everywhere (web runs `next typegen` first) plus root tooling (`typecheck:root`)             |
| `pnpm test` / `test:watch` / `test:coverage` | Vitest per package via Turborepo / all projects in watch mode / with v8 coverage (no thresholds yet)       |
| `pnpm test:integration`                      | API integration suites against PostgreSQL (`caselens_test`, created and migrated automatically)            |
| `pnpm test:e2e`                              | Playwright: smoke on dev servers (reused locally), run tests on a production build with their own database |
| `pnpm storybook` / `storybook:build`         | Component stories on `http://127.0.0.1:6006` / the same as files in `apps/web/storybook-static`            |
| `pnpm test:stories`                          | Playwright: builds Storybook and checks every story in both themes (no API, no database)                   |
| `pnpm e2e:install-browsers`                  | Downloads Chromium for Playwright (add `--with-deps` on Linux CI)                                          |
| `pnpm format` / `format:check`               | Prettier write / check                                                                                     |
| `pnpm check:boundaries`                      | Architecture rules (dependency-cruiser + env-access ESLint rule)                                           |
| `pnpm clean`                                 | Removes build outputs and caches                                                                           |
| `pnpm db:up` / `db:down` / `db:logs`         | Compose wrappers for PostgreSQL (data persists in the `caselens_postgres-data` volume)                     |
| `pnpm db:migrate`                            | Apply SQL migrations as the owner, then create/update the restricted app role from `DATABASE_URL`          |
| `pnpm db:seed` / `db:reset`                  | Idempotent synthetic seed / drop schema, migrate and seed (both refuse `NODE_ENV=production`)              |

`pnpm install` is the install command. There's intentionally no `install` script, because that name is an npm lifecycle hook.

## Tests

- **Unit / smoke (Vitest):**
  - Every package's public export and its workspace dependencies resolve.
  - The web placeholder page renders (React Testing Library), and `apiFetch` targets `/api/v1`.
  - Catalog: validation layers, limits, reducer (including property tests), fallback surface, JSON Schema snapshots per component.
  - Renderer: fallbacks with siblings intact, escaping, event routing, render counts per patch, server rendering and hydration, one test per component with `axe-core` structural checks.
  - API: `buildApp` construction, `healthz`/`readyz`, `/me`, request-id propagation, error envelope, config fail-fast, log redaction, and the startup/shutdown lifecycle including signals.
  - Contracts, fixtures and `packages/db` (schema inventory, migrations present, app-role URL parsing).
  - Root script wiring (Turborepo dry run).
  - The boundary checker, run against generated violation fixtures.
- **Integration (Vitest + PostgreSQL, `pnpm test:integration`):** five suites in `apps/api/src/testing`: tenant isolation across two organizations, the role × route authorization matrix, concurrent gap-free event `seq`, append-only `audit_log` for the app role, and auth/platform (cookies, `/me` per role, untrusted origin, dataset and case paging, `readyz` 503).
- **End-to-end (Playwright, Chromium):** the placeholder page, `/api/v1/healthz` through the web origin, and an axe accessibility scan. Run tests against `next start` cover a streamed run, cancel, a forced disconnect, the `204` stop, keepalives past 30 s and retry after an API crash.

## Boundaries

`pnpm check:boundaries` fails on, among other things:

- an AI SDK import outside `packages/agent`
- a Drizzle or `pg` import outside `packages/db`
- a Better Auth import outside `apps/api/src/platform/auth` (including `packages/db`)
- env access outside `apps/api/src/platform/config`
- `web` importing `api`, `agent` or `db`
- `agent` importing `db` or Fastify
- `renderer` importing `apps/*`, `db`, `agent`, Fastify or Next.js; `catalog` or `contracts` importing React
- cross-feature imports other than through another feature's `index.ts` (API and web)
- in `apps/web`: `shared` importing `app` or `features`, a feature importing `app`, any route handler or `app/api/`, an `@/` import that doesn't resolve, and Axios, Zod or contracts reachable from the root layout
- deep or relative cross-package imports
- cycles
- undeclared dependencies

The rules are in `.dependency-cruiser.cjs` and `packages/config/eslint/index.js`. Evidence that they work: [Spike E](docs/spikes/e-boundaries.md).

## Adding things

- **A package:** create `packages/<name>/` with `package.json` (`@caselens/<name>`, `private`, `type: module`, exact versions, `exports: { ".": "./src/index.ts" }`, scripts `typecheck lint test clean`), a `tsconfig.json` extending `@caselens/config/tsconfig/*.json`, a `vitest.config.ts` using `@caselens/config/vitest`, and `src/index.ts`. Add it to `ALLOWED_WORKSPACE_DEPS` in `.dependency-cruiser.cjs` (and to the ADR 0002 graph), then run `pnpm install`.
- **An API feature:** fill `apps/api/src/features/<slice>/` with `index.ts` (public service), what it needs of `routes.ts`, `service.ts` and `repository.ts`, and colocated tests, put request and response schemas in `@caselens/contracts`, and register its routes in `src/app.ts`. Other slices may import only its `index.ts`.
- **A web feature:** add `apps/web/src/features/<slice>/` with `index.ts`, `README.md` and a folder for each responsibility it really has (`components/`, `hooks/`, `api/` and so on). Routes stay in `src/app/` and import the feature as `@/features/<slice>`. See the [folder and coding standard](docs/architecture/frontend/folder-and-coding-standard.md).

## Documentation

- ADRs: [0001 monorepo](docs/adr/0001-monorepo-layout.md), [0002 boundaries & package strategy](docs/adr/0002-package-boundaries.md), [0003 boundary tool](docs/adr/0003-boundary-enforcement.md), [0004 versions](docs/adr/0004-runtime-and-versions.md), [0005 auth](docs/adr/0005-auth-integration.md), [0006 SSE / same-origin](docs/adr/0006-sse-same-origin.md), [0007 Phase 2 backend](docs/adr/0007-phase-2-backend.md), [0008 generative UI runtime and Gate A](docs/adr/0008-generative-ui-runtime.md), [0009 frontend stack](docs/adr/0009-frontend-stack.md), [0010 agent integration](docs/adr/0010-agent-integration.md), [0011 SSE gateway and run routes](docs/adr/0011-sse-gateway.md), [0012 browser sequencer and session stream](docs/adr/0012-browser-session-stream.md), [0013 Phase 6 actions and approvals](docs/adr/0013-actions-and-approvals.md), [0014 Phase 7 decisions](docs/adr/0014-phase-7-security-observability.md), [0015 frontend layers](docs/adr/0015-frontend-layers.md) (partly superseded by 0016), [0016 web features with responsibility folders](docs/adr/0016-web-responsibility-folders.md)
- [Web architecture](docs/architecture/frontend/README.md) (`apps/web` folders, responsibilities, naming, refactoring roadmap)
- [Frontend architecture guide](docs/frontend-architecture.md) (`@/` imports, client and server components, tests, screen behaviour)
- Spikes: [docs/spikes/](docs/spikes/README.md)
- [Threat model (outline, incomplete)](docs/threat-model.md)
- [Development guide](docs/development.md) (setup, daily commands, Git hooks, commit messages, secret scanning)
- [Runbook](docs/runbook.md)
- [CI and CD](docs/ci-cd.md) (workflows, Dependabot, manual GitHub settings, troubleshooting, Phase 8 deployment design)
- Source spec: [`docs/CaseLens Product Requirements and Technical Architecture.pdf`](docs/CaseLens%20Product%20Requirements%20and%20Technical%20Architecture.pdf).
