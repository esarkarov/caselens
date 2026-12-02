# ADR 0002 — Package boundaries and internal-package strategy

- Status: Accepted (Phase 1, 2026-11-29)

## Context

The architecture depends on strict dependency direction. Model output is untrusted, the agent sees data only through ports, and persistence and AI vendors stay isolated. Internal packages must also work the same way in Next.js, Fastify (dev and build), Vitest and the Turborepo cache.

## Decision

### Allowed dependency graph (acyclic)

```text
web       → renderer, contracts, catalog (type-only)
renderer  → catalog, contracts
catalog   → contracts
api       → agent, catalog, contracts, db, fixtures
agent     → catalog, contracts            (data only via ports injected by api)
db        → contracts
fixtures  → contracts
evals     → agent, catalog, fixtures, contracts
contracts → zod only
config    → nothing (tooling presets; importable only from tooling files)
tests/*   → no app/package source imports
```

Additional rules (all enforced by `pnpm check:boundaries`, see ADR 0003):

1. Only `packages/agent` imports `ai` / `@ai-sdk/*`.
2. Only `packages/db` imports `drizzle-orm` / `drizzle-kit`.
3. Only `apps/api/src/platform/config` reads environment variables.
4. Shared types are inferred from Zod schemas in `contracts`; duplicate hand-written interfaces are rejected in review. This is a convention: it isn't cheap to enforce mechanically.
5. `apps/web` never imports `apps/api`, `agent` or `db`. `server-only` will mark server-only web modules once any exist; none exist in Phase 1.
6. `agent` never imports `db`, `fastify`, `pg` or `drizzle-orm`.
7. API features use another feature only through its `index.ts`.
8. Cross-package imports go through the package name and its public entry, never through relative paths or deep `src/` paths.
9. No circular imports.
10. Every npm import is declared in the importing package's `package.json`.

### Environment-variable exception path

These tooling files, evaluated by build tools at startup, may also read env:

- `apps/web/next.config.ts`: `CASELENS_API_ORIGIN` for the dev/build rewrite. No `NEXT_PUBLIC_*` variables are used.
- `tests/e2e/playwright.config.ts`: `CI`.
- `.husky/install.mjs`: `CI` and `NODE_ENV`, to skip installing Git hooks on CI servers and in production installs (review note, 2026-12-02; see [ADR 0009](0009-frontend-stack.md) amendment).

The list is explicit in `ENV_ACCESS_ALLOWED_FILES` (`packages/config/eslint/index.js`). Adding an entry requires a review note. Phase 2 needed no new entry: `drizzle-kit generate` works without credentials, and migrations run through `runMigrations(url)` with the URL passed in by `apps/api` ([ADR 0007](0007-phase-2-backend.md)).

### Internal-package strategy: TypeScript source exports

Each package exposes `"exports": { ".": "./src/index.ts" }` (`@caselens/config` exposes preset subpaths). Packages have no build step.

| Option                      | Pros                                                                                                 | Cons                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Source exports (chosen)** | No build-order coupling; instant feedback in dev; one tsconfig per package; Turbo caches stay simple | Every consumer must transpile TS; packages can't be published as-is                                        |
| Built `dist` per package    | Standard npm shape; consumers need no TS support                                                     | `^build` ordering for every task, watch builds in dev, source maps and declaration maps, stale-`dist` bugs |

How each consumer handles it (each verified):

- **Next.js 16 (Turbopack)** transpiles workspace packages automatically, so `transpilePackages` isn't needed. `next build` succeeds and renders values imported from `@caselens/contracts` and `@caselens/renderer`.
- **Fastify:** `tsx` in dev; `tsup` bundles `@caselens/*` into `dist/main.js` (`noExternal`) and keeps npm deps external.
- **Vitest** imports TS directly.
- **Turborepo:** `transit` tasks propagate source changes.

TypeScript uses `moduleResolution: "Bundler"` everywhere, because every target goes through a bundler or TS-aware loader (Turbopack, tsup, tsx, Vite). `NodeNext` would force `.js` extensions on imports for no benefit.

## Consequences

- If a package ever has to run without a bundler, it needs a build step.
- `.ts` files inside packages must not use non-erasable syntax unless every consumer supports it. All current consumers do.
