# ADR 0003 — Boundary-enforcement tool

- Status: Accepted (Phase 1, 2026-11-29)

## Context

ADR 0002's rules must be enforced by tooling, not convention. Two candidates were evaluated on the same violation fixture in [Spike E](../spikes/e-boundaries.md): dependency-cruiser 18.9.0 and eslint-plugin-boundaries 7.4.5.

## Decision

Use **dependency-cruiser** for import-graph rules and the **ESLint core** rules `no-restricted-syntax` and `no-restricted-imports` for env access. Both run through one command, `pnpm check:boundaries` (`scripts/check-boundaries.mjs`); the env rule also runs in `pnpm lint`.

| Criterion                                            | dependency-cruiser                               | eslint-plugin-boundaries                                        |
| ---------------------------------------------------- | ------------------------------------------------ | --------------------------------------------------------------- |
| Package-level graph                                  | Yes (path rules plus `$1` group references)      | Yes (element types)                                             |
| Folder-level rules (feature isolation, public entry) | Yes                                              | Yes                                                             |
| npm-package rules (`ai`, `drizzle-orm`, `fastify`)   | Yes (resolved paths)                             | Yes (`external`)                                                |
| Cycles                                               | Yes (`circular`)                                 | No (needs eslint-plugin-import, which has no ESLint 10 support) |
| Type-only imports (`web → catalog`)                  | Yes (`dependencyTypesNot: ['type-only']`)        | Not with the legacy rules; v7 unverified                        |
| Unresolvable / undeclared deps                       | Yes (`couldNotResolve`, `npm-no-pkg`)            | No                                                              |
| Env access                                           | No (not an import); covered by ESLint core rules | No; also needs ESLint core rules                                |
| Fixture coverage                                     | 13/13 head-to-head (15/15 incl. spec 7.2 rules)  | 8/13                                                            |
| Speed (fixture)                                      | ≈2.6s                                            | ≈3.8s                                                           |
| ESLint 10 compatibility                              | n/a (standalone)                                 | Yes, but the tested rules are deprecated in v7                  |
| Maintenance                                          | Active; v18.9.0, `engines` include Node 26       | Active; v7 recently migrated its API                            |

## Consequences

- Rules live in `.dependency-cruiser.cjs`. The allowed workspace graph is a single table (`ALLOWED_WORKSPACE_DEPS`).
- The checker is tested by `tests/repo/src/boundaries.test.ts` against generated fixtures, so the real tree is never modified.
- There are no in-editor squiggles for graph rules. CI and `pnpm check:boundaries` are the gate.

## Amendment (2026-12-03): rules for the API slices

Decided: `api-platform-no-features`, `api-feature-type-only` (cross-slice imports are `import type`) and `api-feature-no-auth-runtime` (non-route feature files don't load `platform/auth`).
None exists yet. Each arrives in `.dependency-cruiser.cjs` with a fixture in `tests/repo` ([roadmap](../architecture/architecture-migration-roadmap.md), M-1 and M-3); until then they are conventions.

## Status note (2026-12-04)

- `api-platform-no-features` and `api-feature-type-only` now exist, enforced by `check:boundaries` with fixtures in `tests/repo`. `api-feature-no-auth-runtime` is not built yet.
- dependency-cruiser counts an inline `import { type X }` as type-only; lint rejects it, as [`apps/api/CLAUDE.md`](../../apps/api/CLAUDE.md) states.

## Status note (2026-12-22): `api-feature-no-auth-runtime` built (P7-S1b)

- The rule exists as decided: a file under `apps/api/src/features/<name>/` other than `routes.ts` or `<x>-routes.ts` may import `platform/auth` only as a type. Test files are not exempt; none imports it. The fixtures in `tests/repo` plant a value import, an import mixing a type and a value, a re-export and two near-miss names (`myroutes.ts`, `routes-helper.ts`); a route file, a `<x>-routes.ts` file and a type-only import stay clean.
- It needed the owner's choice (a) of the P7-S1 report: the member-name rule moved from `platform/auth` into its own module, `platform/member-name`, so the four feature files that cut a member's name no longer load Better Auth.

## Amendment (2026-12-28): rules for the web layers

[ADR 0015](0015-frontend-layers.md) adds `entities/` and, in two features, inner layers. Their rules arrive before the folders, in `.dependency-cruiser.cjs`, each with a planted violation in `tests/repo`:

- **Features:** `web-feature-edges:<name>`, generated from `FEATURE_EDGES`, and `web-feature-edges` for a feature without an entry. The list starts with the 15 imports of today and only shrinks. This narrows `web-feature-isolation`, which stays. Test files are exempt.
- **Entities:** `web-entities-direction`, `web-entity-isolation`, `web-entity-public-entry`, `web-entity-rules-pure`, `web-rules-use-entity-rules`. `web-shared-no-app-or-features` also names `entities`.
- **Layers:** `web-domain-pure`, `web-application-ports`, `web-application-no-react`, `web-application-renderer-types`, `web-infrastructure-direction`, `web-plain-module-no-ui`.

`web-entity-rules-pure`, `web-domain-pure` and `web-application-ports` use `reachable`, which follows indirect and type-only imports. Such a rule cannot tell a type from a value, and the renderer reaches React, so `application/` has two direct rules for React and for the renderer.

- **Exceptions:** `features/navigation/shell-context.ts` and `features/auth/session-end.ts` in `web-plain-module-no-ui`, without an end date.
- **Limit:** `application/` could reach React through a web `.ts` file that is neither a hook nor a component. No module in `shared/lib` is one today.

## Amendment (2026-12-28): components never import `application/`

[ADR 0015](0015-frontend-layers.md) lists what `components/` may import, and `application/` is not on the list, but no rule checked it. `web-components-no-application` now does: a file in `components/` of a slice imports nothing from `application/`, a type included. Test files are exempt.

- It counts direct imports only, not `reachable` ones: a component uses hooks, and hooks reach `application/`.
- `tests/repo` plants a type-only import as the violation. A component that reaches `application/` through a hook, and a test file that imports it, stay clean.
- The rule comes before the first `application/` folder, so nothing in the web app breaks it today.
- **Limit:** a hook that re-exports something from `application/` would hide it from this rule.

## Amendment (2026-12-28): the layer rules are temporary

[ADR 0016](0016-web-responsibility-folders.md) replaces the inner layers by responsibility folders. No rule changes with this note.

- **Temporary:** `web-domain-pure`, `web-application-ports`, `web-application-no-react`, `web-application-renderer-types`, `web-infrastructure-direction`, `web-components-no-application`, `web-plain-module-no-ui` and `web-rules-use-entity-rules`. They protect the old folders until a batch replaces them, and are no reason to keep those folders.
- **They stay:** the tool, the planted violations, and the rules for features, entities, `shared/`, the root layout and the proxy.
- **A batch that moves a file also moves its protection:** the rule, its planted violation and every test that reads the file by path. No file may lose a rule without the owner's approval.
- **From the first batch on, a check enforces that a finished feature has only approved files at its root.** It grows with each batch.
- **Limit:** the temporary rules match the old places only. A file that moves out of them loses its rule without a report ([roadmap](../architecture/frontend/refactoring-roadmap.md#protection-that-would-disappear-without-a-report)).

## Amendment (2026-12-28): rules for the responsibility folders

The rules for the folders of [ADR 0016](0016-web-responsibility-folders.md) exist before the first file moves. Every temporary rule stays unchanged beside them until the last batch, so no file is without a rule in between.

- **Pure folders:** `web-pure-folders` and `web-shared-pure-folders` (both `reachable`), `web-models-imports`, `web-constants-imports`, `web-pure-use-entity-rules`.
- **`api/`:** `web-api-no-ui`, `web-api-renderer-types`, and `web-api-transport-passed-in` for `send-command.ts` and `session-stream.ts` of `workspace`.
- **`hooks/`, `components/`, `testing/`:** `web-hooks-no-components`, `web-components-api`, `web-no-testing-in-production`.
- **Exceptions, one file each, with a rule of their own for everything that is not excepted:** `features/audit/utils/surface-at.ts` (`web-surface-at-pure`, `web-surface-at-no-react`) and `features/auth/components/session-boundary.tsx` (`web-session-boundary-api`). They have their own names because dependency-cruiser joins `reachable` rules with the same name.
- **Names that dependency-cruiser can't see** are limited by ESLint: the blocks `caselens/web-api-folder` and `caselens/web-hooks-and-components`. They repeat the options of `caselens/web-imports`, because a later block replaces them.
- **Two repository tests:** the root of a finished slice (`web-conventions.test.ts`), and the paths in mocks and dynamic imports (`web-mock-paths.test.ts`), because Vitest does not report a mock whose path leads nowhere.
- **A rule that matches nothing passes without a message.** So `tests/repo` requires a planted violation for every web rule, and for every folder and package that a rule of this amendment names in `path`. A wrong name in `pathNot` makes a rule stricter, and the clean fixture fails.
- Test files are exempt from all of these import rules.
- **Limit:** most of these rules match no file of today; each starts with the batch that moves the first file into its folder. `schemas/` and `config/` have no rule, and no file yet.

## Amendment (2026-12-29): the rules for the old web layers are removed

By the owner. No file is left in `domain/`, `application/`, `infrastructure/` or beside the entry of a slice, so the rules marked temporary on 2026-12-28 end, with their planted violations:

| Removed                                                    | What covers the same code                                                                                               |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `web-domain-pure`                                          | `web-pure-folders`                                                                                                      |
| `web-application-ports`                                    | `web-api-transport-passed-in` for the four files that were there and are now in `api/`; `web-pure-folders` for the rest |
| `web-application-no-react`, `web-infrastructure-direction` | `web-api-no-ui`                                                                                                         |
| `web-application-renderer-types`                           | `web-api-renderer-types`                                                                                                |
| `web-components-no-application`                            | `web-components-api`                                                                                                    |
| `web-plain-module-no-ui`                                   | `web-pure-folders`, `web-api-no-ui`, and `web-entity-rules-pure` for `rules.ts`                                         |
| `web-rules-use-entity-rules`                               | `web-pure-use-entity-rules`, and `web-api-transport-passed-in` for the four files                                       |

- **Two rules are stricter, so that nothing is lost.** `web-entity-rules-pure` also refuses `api/`, `hooks/`, `components/` and `testing/` of a slice and `shared/hooks`. `web-api-transport-passed-in` also covers `run-events.ts` and `surface-origin.ts`, and also refuses the `index.ts` of a feature.
- **The pattern for `use-*.ts` outside `hooks/` ends** in `web-pure-folders`, `web-shared-pure-folders`, `web-surface-at-pure` and `web-api-no-ui`. It covered hooks at the root of a slice, where no file may stand now.
- **The root check covers every folder** in `features/` and `entities/` without a list, so a new slice is checked from its first file. It refuses `domain/`, `application/` and `infrastructure/` at any depth of a slice.
- **What is looser than the old rules:** `web-api-transport-passed-in` allows types and counts direct imports only, as decided on 2026-12-28. The files it covers may import values only from places that have a pure rule of their own, or from `schemas/` and `config/`.
- **Limit:** `schemas/` and `config/` have no rule, and still no file.

## Amendment (2026-12-30): rules for `schemas/` and the form library

By the owner, with the first files in `schemas/` ([ADR 0009](0009-frontend-stack.md)). The limits above and the one in [ADR 0016](0016-web-responsibility-folders.md) now hold for `config/` only.

- `web-schemas-imports`: `schemas/` imports only Zod, contracts, and the models, constants, pure utils and other schemas of its slice.
- `web-schemas-types-only`: `utils/` and `api/` take only types from `schemas/`.
- `web-zod-only-in-schemas`: nothing else in `apps/web/src` imports Zod, tests included.
- `web-form-library` and `web-schema-resolver-types`: only `components/` and `hooks/` use React Hook Form. `shared/utils/schema-resolver.ts` takes types only. Tests are exempt from the first.
- `web-no-form-devtools`: `react-hook-form/devtools` is refused everywhere, because it shows typed values, passwords included.

## Amendment (2026-12-30): rules for stories

By the owner, with Storybook ([ADR 0009](0009-frontend-stack.md)).

- `web-no-stories-in-production`: only a story and `.storybook/` import a story, `.storybook/` or a Storybook package. Tests are not exempt.
- `web-story-own-feature`: a story imports no other feature, also where its feature may.
- `web-components-api`, `web-no-testing-in-production` and the ESLint block for hooks and components treat a story as a test file.

## Amendment (2026-12-30): the decision of an approval gets its transport passed in

By the owner. `web-api-transport-passed-in` also covers `features/approvals/api/send-decision.ts`. It gets its requests, its error reader and the clock as arguments. `hooks/use-approval-decision.ts` supplies the real ones. The rule stays the same for the four files of `workspace`.

## Amendment (2026-12-30): rules for `services/`

By the owner, with the first service ([ADR 0016](0016-web-responsibility-folders.md)).

- `web-services-no-ui`: `services/` reaches no React, Next.js, Radix UI, hook, component, `shared/ui`, `shared/hooks` or `shared/sse`.
- `web-services-transport-passed-in`: only `create-*.ts` connects a service to requests. Types are allowed. `api/send-command.ts` of `workspace` may be imported, because its own rule keeps it free of transport.
- `web-components-no-services`: neither `components/` nor `api/` imports `services/`.
- The pure folders and an entity's `rules.ts` do not reach `services/` either. The ESLint block `caselens/web-hooks-and-components` also covers `services/`.
- Each rule has planted violations and a clean fixture. Test files are exempt.

## Amendment (2026-12-31): no exception for `session-boundary.tsx`

By the owner. `web-session-boundary-api` is removed. `features/auth/components/session-boundary.tsx` imports nothing from `api/` or `shared/sse` any more, so `web-components-api` covers it like every other component. The exception for `surface-at.ts` stays.

## Amendment (2027-01-02): `ui/` in place of `components/`

By the owner, with the new folder name ([ADR 0016](0016-web-responsibility-folders.md#amendment-2027-01-02-components-is-called-ui)).

- Every rule and the ESLint block that named `components/` of a slice name `ui/`. The names of the rules stay, such as `web-components-api`: they say what is checked, not the folder.
- New: `web-no-components-folder` refuses a file in `components/` of a feature or an entity, because the other rules would no longer see it. It needs an import in that file. `web-conventions.test.ts` refuses the folder at any depth, without that limit.

## Amendment (2027-01-02): rules for layered folders

By the owner, with the layers of `features/approvals` ([ADR 0016](0016-web-responsibility-folders.md#amendment-2027-01-02-the-structure-of-approvals-is-the-standard)).

- **New:** `web-layered-api-importers`, `web-layered-mapper-importers`, `web-layered-repository-importers`, `web-layered-query-in-hooks` and `web-layered-no-ui`, and the ESLint block `caselens/web-layered-features` for the server's shapes. `web-conventions.test.ts` allows `mappers/` and `repositories/` only in a layered folder.
- **One list.** `packages/config/eslint/web-layered-slices.json` names the layered folders, each with the contract types that only its data layer may know. dependency-cruiser, ESLint and the repository tests read it, and the tests plant the violations for each folder in it. Today it holds `features/approvals` only.
- **Replaced:** the amendment of 2026-12-30 on the decision of an approval. `send-decision.ts` no longer exists, so `web-api-transport-passed-in` covers the four files of `workspace` only. The repository of `approvals` holds these steps.
