# ADR 0001 — Monorepo and workspace layout

- Status: Accepted (Phase 1, 2026-11-29)

## Context

CaseLens is a modular monolith: one Next.js app, one Fastify API and one PostgreSQL database. Shared contracts, the component catalog, the renderer, the agent and persistence must evolve together while their dependencies stay explicit and acyclic. The spec rules out microservices, brokers, queues, caches, GraphQL, tRPC and WebSockets.

## Decision

- **One repository with pnpm workspaces and Turborepo.** Workspace globs are `apps/*`, `packages/*` and `tests/*`.
- **Apps:**
  - `apps/web`: Next.js App Router.
  - `apps/api`: Fastify, with vertical-slice features under `src/features/*` and cross-cutting code under `src/platform/*`.
- **Packages:** `contracts`, `catalog`, `renderer`, `agent`, `db`, `fixtures`, `evals` and `config`. All are scoped `@caselens/*`, private and ESM.
- **Tests:**
  - `tests/e2e`: Playwright against running apps.
  - `tests/repo`: repository-level checks, covering root script wiring and the boundary checker itself.
- **Empty future slices** keep a `README.md` that states their purpose and planned files, not placeholder code. Maximum folder depth inside any `src/` is 3.
- **Turborepo tasks:** `build`, `lint`, `typecheck`, `test`, `test:e2e`, `dev` and `clean`, plus root tasks `//#lint:root`, `//#typecheck:root`, `//#format:check` and `//#check:boundaries`. A `transit` task (`dependsOn: ["^transit"]`) makes changes in a dependency's source invalidate dependents' `lint`/`typecheck`/`test` caches without serialising them. This was verified: editing `contracts` re-ran every dependent's tests and left `repo-tests` cached.
- **Root scripts call the same commands locally and in CI.** `pnpm install` is the install command; there's deliberately no `install` script, because that name is an npm lifecycle hook.

## Consequences

- A single lockfile and a single version for each dependency.
- Package-local scripts make each package independently runnable (`pnpm --filter <name> <script>`).
- `tests/repo` reads root files, so its `turbo.json` declares them as inputs (`$TURBO_ROOT$/...`).
- Turbo hashes respect `.gitignore` only inside a git repository. Until the repo is initialised, generated files (for example `next-env.d.ts`) can cause one-off cache misses.

## Amendment (2026-12-01): route groups and folder depth

Next.js route groups `(…)` do not count toward the maximum folder depth of 3 inside `src/`, because they do not change the URL, so `apps/web/src/app/(app)/cases/[caseId]/` is depth 3 ([frontend architecture](../frontend-architecture.md); checked by `tests/repo/src/web-conventions.test.ts`).

## Amendment (2026-12-02): README-only folders

The folders under `src/` that hold only a `README.md` today stay until their code arrives: `apps/api/src/features/{actions,usage}`, `apps/api/src/platform/{db,tracing}`, `apps/web/src/features/{approvals,audit,settings,usage}` and `apps/web/src/shared/ui`. Don't create new ones. A new folder appears with its first real file, as the [frontend architecture](../frontend-architecture.md) guide says. This replaces "Empty future slices keep a `README.md`" for folders that don't exist yet.

## Amendment (2026-12-03): folder depth

Inside any `src/`, at most 4 folders count; route groups still don't. The fourth level groups files inside an existing feature or shared folder and adds no new layer. This replaces "Maximum folder depth inside any `src/` is 3" and departs from PRD 7.5.7.

`tests/repo/src/web-conventions.test.ts` checks the count in `apps/web/src`. No tool checks the other `src/` folders, or what the fourth level is used for.

## Amendment (2026-12-03): what a feature folder holds

A feature holds what it needs. `index.ts` stays its public entry. `components/`, `queries.ts` and `use-<x>.ts` keep their meaning in the web app, as `routes.ts`, `service.ts` and `repository.ts` do in the API. Other modules sit beside them, named for what they do; `utils`, `helpers`, `types` and `services` are not such names. Subfolders are allowed within the depth limit. This departs from PRD 7.5.3.

`pnpm check:boundaries` keeps `index.ts` the only public entry. No tool checks the names or the contents.

## Amendment (2026-12-28): entities and inner layers in the web app

`apps/web/src` gets a fourth top folder, `entities/`, between `features/` and `shared/`. The features `workspace` and `approvals` group their modules in `domain/`, `application/` and `infrastructure/`; the other features stay flat. This refines "Other modules sit beside them" above. An entity may have a second public entry, `rules.ts`, beside `index.ts`. The depth limit of 4 folders and the names that are not used stay as they are. The decision and its reasons are in [ADR 0015](0015-frontend-layers.md).

## Amendment (2026-12-28): responsibility folders in the web app

[ADR 0016](0016-web-responsibility-folders.md) supersedes two points, **for `apps/web/src` only**:

- **Of the amendment of 2026-12-03:** that `queries.ts`, `use-<x>.ts` and other modules sit beside `index.ts`, and that `utils` is no name for a module. In the web app every file has a folder for its responsibility, `utils/` for pure helper functions among them.
- **Of the first amendment of 2026-12-28:** the folders `domain/`, `application/` and `infrastructure/`, and that the other features stay flat.

`index.ts` as the public entry, `entities/`, `rules.ts`, the depth limit of 4 folders, route groups, "a folder appears with its first real file" and everything about the API stay. The web code still has the old structure and moves only in approved batches.

## Amendment (2026-12-30): the name `services` in the web app

For `apps/web/src` only, `services` is now a folder name of a feature ([ADR 0016](0016-web-responsibility-folders.md)). This changes "`utils`, `helpers`, `types` and `services` are not such names" for the web app. It stays for the API and the packages.
