# Spike E — Boundary enforcement tooling

Date: 2026-11-29. Status: complete. Decision recorded in [ADR 0003](../adr/0003-boundary-enforcement.md). Artefacts: [`e-boundaries/`](e-boundaries/).

## Question

Which tool should enforce the architecture rules of ADR 0002 mechanically: dependency-cruiser, or an ESLint boundaries plugin (`eslint-plugin-boundaries`)? The rules cover the package graph, folder-level rules, npm-package restrictions, env access, public entry points and cycles.

## Method

1. Built a hermetic fixture monorepo generator (`tests/repo/src/fixture-repo.ts`). It creates a temp directory with junction-linked `@caselens/*` packages, stub npm modules (`ai`, `drizzle-orm`, `fastify`, `zod`), a clean baseline and one file per rule violation.
2. Ran **both** tools against the **same** generated fixture, with violations applied.
   - dependency-cruiser 18.9.0 used the repo's `.dependency-cruiser.cjs` through `scripts/check-boundaries.mjs`.
   - `eslint-plugin-boundaries` 7.4.5 was installed only in a scratch project, outside the workspace, and run with ESLint 10.16.0 plus `eslint-import-resolver-typescript` 4.4.5. Its config expressed the same policies ([`eslint-plugin-boundaries.config.js`](e-boundaries/eslint-plugin-boundaries.config.js)).
3. Wrote checker tests (`tests/repo/src/boundaries.test.ts`). They cover the clean real tree passing, the clean fixture passing, and every violation in the fixture failing under its named rule.
4. Ran a manual demonstration on the real tree.

## Confirmed

### Same-fixture comparison

| Violation (fixture file)                                                | dependency-cruiser + ESLint env rule                                  | eslint-plugin-boundaries 7.4.5                                                                     |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| AI SDK outside `agent` (`catalog/uses-ai.ts`)                           | ✅ `ai-sdk-only-in-agent`                                             | ✅ `external`                                                                                      |
| Drizzle outside `db` (`api/features/cases/uses-drizzle.ts`)             | ✅ `drizzle-only-in-db`                                               | ✅ `external`                                                                                      |
| `agent` → `fastify`                                                     | ✅ `agent-no-db-or-http-framework`                                    | ✅ `external`                                                                                      |
| `web` → `db`                                                            | ✅ `workspace-graph:apps/web`                                         | ✅ `element-types`                                                                                 |
| `contracts` → `catalog` (graph + "zod only")                            | ✅ `workspace-graph:packages/contracts`, `contracts-only-zod`         | ✅ `element-types` (graph only)                                                                    |
| API feature → other feature's repository                                | ✅ `api-feature-isolation`                                            | ✅ `entry-point`                                                                                   |
| Relative deep import across packages                                    | ✅ `public-entry-only`, `no-relative-cross-package`                   | ✅ `entry-point` (no "relative path" distinction)                                                  |
| e2e test importing app source                                           | ✅ `tests-no-source-imports`                                          | ✅ `element-types`                                                                                 |
| Circular import                                                         | ✅ `no-circular`                                                      | ❌ no cycle rule (`import/no-cycle` lives in eslint-plugin-import, which only supports ESLint ≤ 9) |
| `web` value-import of `catalog` (types only allowed)                    | ✅ `web-catalog-type-only`                                            | ❌ not expressed with the legacy rules                                                             |
| Deep import by package name, blocked by `exports`                       | ✅ `no-unresolvable`                                                  | ❌ unresolved imports silently ignored                                                             |
| npm import not declared in package.json                                 | ✅ `no-undeclared-dependency`                                         | ❌                                                                                                 |
| `process.env` / `import.meta.env` / destructured / `node:process`       | ✅ ESLint core `no-restricted-syntax` / `no-restricted-imports` (4/4) | ➖ not a boundaries feature; it would also need the same core ESLint rules                         |
| `catalog` importing React (spec 7.2, added after the comparison)        | ✅ `catalog-no-react`                                                 | not run                                                                                            |
| `api` importing React / renderer (spec 7.2, added after the comparison) | ✅ `api-no-ui-frameworks`                                             | not run                                                                                            |
| **Total (import rules)**                                                | **15 / 15 categories** (13 in the head-to-head)                       | **8 / 13**                                                                                         |
| Time on the fixture (cold)                                              | ≈2.6s (whole checker, both halves)                                    | ≈3.8s                                                                                              |
| Time on the real repo                                                   | ≈2.3s                                                                 | not measured                                                                                       |

The plugin also printed deprecation warnings for `element-types`, `external`, `entry-point` and `no-private`. v7 consolidates them into a single `boundaries/dependencies` rule with a new selector syntax. We didn't port the comparison config to that syntax, so it's possible that v7 `dependencies` could express type-only imports (via dependency kinds). That's unverified.

### Manual demonstration on the real tree

```text
$ cat > apps/web/src/shared/lib/boundary-probe.ts   # imports @caselens/db and reads process.env.SECRET
$ pnpm check:boundaries
Boundary check failed with 2 violation(s):
  x no-unresolvable  apps/web/src/shared/lib/boundary-probe.ts -> @caselens/db
  x env-access  apps/web/src/shared/lib/boundary-probe.ts:3:37  Environment variables may only be read in apps/api/src/platform/config (ADR 0002). Inject configuration instead.
[ELIFECYCLE] Command failed with exit code 1.
$ rm apps/web/src/shared/lib/boundary-probe.ts
$ pnpm check:boundaries
Boundary check passed (apps, packages, tests).
```

In the real tree, `apps/web` doesn't declare `@caselens/db`, and pnpm's strict layout makes the import unresolvable. If the dependency were declared, the import would hit `workspace-graph:apps/web`, which is covered by the fixture test.

### Checker tests

`pnpm --filter @caselens/repo-tests test` runs 23 boundary tests: the real tree passes, the clean fixture passes, the violated fixture fails, and each of the 20 expected `(rule, file)` pairs is reported. All pass.

### A bug found by the tests

At first, the depcruise `exclude` option contained `node_modules`. That silently dropped **every npm edge**, so the AI SDK and Drizzle rules could never fire, even on the real tree. The fixture tests caught it. `node_modules` is now handled only by `doNotFollow`.

## Assumed / unverified

- The ESLint plugin's v7 `boundaries/dependencies` syntax (see above).
- Editor integration: dependency-cruiser gives no in-editor squiggles. The env-access half runs inside normal ESLint, so it does show in the editor.

## Limitations

- Aliased env access (for example `import p from 'node:process'` is caught, but `const p = process; p.env` is not) can't be fully caught statically. Code review covers the rest.
- dependency-cruiser analyses only `apps/`, `packages/` and `tests/`. Root tooling files are linted but not graph-checked.

## Decision

Use **dependency-cruiser** for the import graph, plus the ESLint core env-access rules. Both run from one command, `pnpm check:boundaries` (`scripts/check-boundaries.mjs`). The env rule also runs in `pnpm lint`. See ADR 0003.

## Impact on the PRD

None.
