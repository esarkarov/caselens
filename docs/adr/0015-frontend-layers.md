# ADR 0015 — Frontend layers

- Status: Accepted (frontend refactoring, 2026-12-28). Supersedes, for the web app, the rejection of `entities/` and of feature `domain/` folders in the [decision register](../architecture/architecture-decision-register.md) (D-01), the [target architecture](../architecture/target-architecture.md) (15.1) and the [migration roadmap](../architecture/architecture-migration-roadmap.md) (section 6). Refines [ADR 0001](0001-monorepo-layout.md) and [ADR 0003](0003-boundary-enforcement.md).

## Context

On 3 December 2026 the review rejected an `entities` layer because no file fitted it. Audit, approvals and settings had no screens then. At commit `5e4075c` the web app has nine features and 15 imports from one feature to another, and 10 of them exist only to reach a shared concept: the signed-in person, a policy, a case or a session. `audit` takes 12 names from `workspace` that describe a session and not the workspace screen.

Two features carry workflow rules that can be tested only through a screen: the commands of the workspace (`use-workspace-commands.ts`, 642 lines) and the decision on an approval.

## Decision

By the owner. Imports flow **`app` → `features` → `entities` → `shared`**.

- **Entities.** Four slices: `person`, `policy`, `case` and `session`. A slice needs consumers in two features. Its query modules may use TanStack Query and `shared/api-client`. An entity imports no feature and no other entity.
- **Entries of an entity.** `index.ts` is the public entry. An entity that also owns rules has a second one, `rules.ts`, with pure code only; the two never export the same name. Only `session` needs both. With one entry, a rule that uses the session would reach React and TanStack Query through it.
- **Inner layers in `workspace` and `approvals` only.** `components/` → `use-*.ts` hooks → `application/` → `domain/`, and `infrastructure/` → `domain/`. The hooks join the two sides: they pass functions of `infrastructure/` to `application/` as arguments.

  | Layer             | May import                                                                           |
  | ----------------- | ------------------------------------------------------------------------------------ |
  | `domain/`         | Contracts, `shared/lib`, an entity's `rules.ts`                                      |
  | `application/`    | `domain/`, contracts, `shared/lib`, an entity's `rules.ts`, types of the renderer    |
  | `infrastructure/` | `domain/`, entities, `shared/api-client`, `shared/sse`, `shared/lib`, TanStack Query |
  | `use-*.ts`        | Every layer except `components/`                                                     |
  | `components/`     | Hooks, `domain/`, entities, query options, `shared/ui`                               |

- **The other seven features stay flat:** `components/`, `queries.ts`, hooks and plain modules. A plain module imports no React, TanStack Query, `shared/ui` or component, and of an entity only its `rules.ts`.
- **Imports between features are a list that only shrinks,** from 15 to 5: `workspace` to `auth` and `navigation`, `audit` to `navigation`, `auth` to `navigation`, `navigation` to `approvals`. A new entry needs the owner's approval.
- **No `views` or `widgets` now.** They come back into question when a route composes three features or needs more than a screen of layout (`views`), or when two routes use one composition (`widgets`).
- **Names.** `components/` keeps its name. The folder states the role and a file name says what the file does, without a role suffix.
- **Ports** only where a second implementation exists in tests: the session stream (built), sending a command, declining a proposal and deciding an approval. Queries get none.
- **Authority.** The server alone decides permissions, limits, money and execution. A web rule, in `domain/` or elsewhere, is for display and workflow, and has to survive being wrong: the server refuses, and the web explains the refusal.

## Consequences

- The layers are built in small steps that keep the behaviour. **Today no file has moved:** `entities/` and the inner folders appear with their first real file.
- The boundary rules come before the folders, in `.dependency-cruiser.cjs`, with a planted violation for each in `tests/repo` ([ADR 0003](0003-boundary-enforcement.md)).
- An exception to a rule needs the owner's approval, covers one file, and is written beside the rule with its reason.
- Rules and request flows get fast tests without a screen. The cost is more files and one more jump when reading.
- React Hook Form and Zod for forms are a separate decision, recorded in [ADR 0009](0009-frontend-stack.md) when the packages arrive.
- Not enforced by a tool: a hook that imports `components/`, the shape of a port, and whether two entries of an entity export the same name.

## Amendment (2026-12-28): partly superseded by ADR 0016

By the owner. [ADR 0016](0016-web-responsibility-folders.md) supersedes:

- **"Inner layers in `workspace` and `approvals` only"** and its table. `approvals` does not get them, and `workspace` loses them in approved batches.
- **"The other seven features stay flat."** Every feature gets a folder for each responsibility.
- **The list of ports as a standing convention.** A port or adapter is a case-by-case decision of the owner. The tests that pass a transport in stay.

These stay: the import direction, the four entities and their isolation, the two entries of `session`, the five imports between features, no `views` or `widgets`, no role suffix, and the authority of the server.

## Amendment (2026-12-30): three imports between features

By the owner. `audit` and `workspace` no longer import `navigation`, so the list goes from 5 to 3: `workspace` to `auth`, `auth` to `navigation`, `navigation` to `approvals`. `audit` has no entry any more and imports no feature.

- **`CaseBreadcrumb`** is in `entities/case`: it draws the way to a case, and two features show it.
- **`usePageReference` and its context** are in `shared/hooks/`. The reference itself stays in `AppShell`, which gives the setter to the context.
- **Enforcement:** `FEATURE_EDGES` in `.dependency-cruiser.cjs`, with a planted violation for each of the two imports in `tests/repo`.
