# ADR 0016 — Web features with responsibility folders

- Status: Accepted (frontend architecture v2, 2026-12-28). Supersedes the inner layers, the flat features and the list of ports of [ADR 0015](0015-frontend-layers.md). Replaces, for the web app, what [ADR 0001](0001-monorepo-layout.md) says about the contents of a feature folder and what [ADR 0009](0009-frontend-stack.md) says about `queries.ts`.

## Context

ADR 0015 gave `workspace` and `approvals` the layers `domain/`, `application/` and `infrastructure/` and kept seven features flat. The owner did not get the architecture they asked for: hooks, queries, words, types and test doubles still stand side by side at the feature roots, two features follow another scheme than the rest, and the repository's own instructions forbade the folders that would sort them.

## Decision

By the owner. The full text is in [docs/architecture/frontend](../architecture/frontend/README.md); this record holds the decisions.

- **Feature-based, with vertical slices.** Atomic Design is optional and applies only in `shared/ui/`. Clean and Hexagonal Architecture give principles, no folders.
- **Every file has a folder for its responsibility:** `components/`, `hooks/`, `api/`, `models/`, `schemas/`, `constants/`, `utils/`, `config/` or `testing/`. One real file is enough for a folder; there are no empty folders. Another name needs the owner's approval.
- **The root of a feature** holds only `index.ts`, `README.md` and files the owner approved by name.
- **Entities follow the same rules,** with `index.ts` and `rules.ts` at the root. For `shared/`, the audit proposes a home for every file, providers and theme included, and the owner approves it.
- **`api/`** manages communication with the server, also when the transport is passed in; the session stream is the example. It may import `queryOptions` and types from TanStack Query. It imports no hook, no component and nothing directly from React.
- **`hooks/`** holds the code that needs React, query and mutation hooks included.
- **`utils/`** holds only cohesive, pure helper functions: no connection, timer, stored state or request flow. The audit proposes a place for `send-command.ts`, `session-end.ts` and similar files one by one, and the owner approves each.
- **`testing/`** holds only test doubles, helpers that several tests use and feature-wide tests. A normal test stays beside its file. Production code never imports from `testing/`.
- **Capability folders** are allowed in a feature with several cohesive workflows. For `workspace` the owner chooses between two trees after the audit.
- **The depth limit** of four folders stays.
- **A batch that moves a file also moves its protection:** the dependency rule, its planted violation and every test that reads the file by path. No file may lose a rule without the owner's approval.
- **From the first batch on, a check enforces that a finished feature has only approved files at its root.** It covers the finished features and grows with each batch.

## What stays

From ADR 0015: the import direction, the four entities and their isolation, the two entries of `session`, the five imports between features, no `views` or `widgets`, no role suffix in file names, and the authority of the server. From ADR 0001: route groups, the first real file, and the whole amendment for the API. From ADR 0009: the stack, data fetching in the browser, no Server Actions or route handlers, and a key factory for each resource. The ban on generic folder names stays for the API and the packages.

## Consequences

- **The code still has the old structure.** No file moves before the owner has approved the audit, the migration matrix and the batch ([roadmap](../architecture/frontend/refactoring-roadmap.md)).
- **Enforcement follows in the batches.** This change is documentation only, so no rule and no test changes with it. That departs from the repository's rule that a record and its enforcement change together, on the owner's instruction. Until then the rules of [ADR 0003](0003-boundary-enforcement.md) stay as temporary protection of the old folders.
- No tool checks today where a file stands, that production code avoids `testing/`, or that `utils/`, `models/`, `constants/` and `api/` keep to their imports. Some rules would stop matching without a report when a file moves; the roadmap lists them.
- The cost is a large number of moves and longer paths. The gain is one scheme for all features and an obvious place for each file.
- The conflict between `interface` and `type` for props stays open.

## Amendment (2026-12-28): after the audit

By the owner, after accepting the audit of commit `20df912`. The [standard](../architecture/frontend/folder-and-coding-standard.md) has the full text.

- **`utils/`** may also hold short browser functions without a connection, timer, stored state or request flow, such as `leave-page.ts`. This changes "only cohesive, pure helper functions".
- **`send-command.ts` and `session-end.ts`** go to `api/`, and `pending-request.ts` to `models/`. This settles the files that the decision left open.
- **`workspace` gets no capability folders.** The owner chose this from the two trees of the audit.
- **`shared/models/`** is an approved folder. `providers.tsx` leaves `shared/` for `app/`.
- **Directly in `src/`** only `proxy.ts`, `instrumentation-client.ts`, `content-security-policy.ts` and their tests are approved.
- **The import table** of the standard is corrected and also covers entities and `shared/`.

No tool enforces these points yet. The rules come in a batch of their own, before the first file moves.

## Amendment (2026-12-29): the migration is finished

By the owner. Every feature, every entity and `shared/` has the structure of this record. "The code still has the old structure", "Enforcement follows in the batches" and "No tool checks today" under _Consequences_, and the last paragraph of the amendment of 2026-12-28, no longer describe the code.

- **Enforced now:** the import rules for the folders, and a test of the root of every folder in `features/` and `entities/` that needs no list ([ADR 0003](0003-boundary-enforcement.md#amendment-2026-12-29-the-rules-for-the-old-web-layers-are-removed)). The rules for `domain/`, `application/` and `infrastructure/` are removed, and these folder names are refused.
- **Stays:** a file moves only with the owner's approval, and its protection moves with it. Another folder name needs the owner's approval.
- **Not enforced by a tool:** what `schemas/` and `config/` import, the folder names in `shared/`, and whether a file stands in the right one of the approved folders.
- **Open:** the later steps that change code, each with its own approval ([roadmap](../architecture/frontend/refactoring-roadmap.md)).

## Amendment (2026-12-30): the engineering standard

By the owner. `docs/architecture/frontend/engineering-standard.md` says what one file may be responsible for: when a function, a hook, a service, a mapper or a repository is right. The folder and coding standard still decides where a file stands. If the two disagree about a place, the folder and coding standard wins.

## Amendment (2026-12-30): `interface` for props

By the owner. A named object shape, props included, is an `interface`. A union is a `type`. Small props may stay inline. This closes "The conflict between `interface` and `type` for props stays open" under _Consequences_.

## Amendment (2026-12-30): `services/` in a feature

By the owner. A feature may have a folder `services/`. It holds a workflow of several operations that share guarded state, without React, and the factory that connects it to the requests. An entity has no such folder. A service gets its requests through its constructor, and no service stands around a single function. The first one is `features/workspace/services/workspace-command-service.ts`. This adds one name to the list in the decision above. Every other new name still needs the owner's approval.

## Amendment (2027-01-02): `components/` is called `ui/`

By the owner. In `apps/web`, the responsibility folder for the React components of a feature or an entity is `ui/`, as in `shared/ui/`. This replaces the name `components/` in the decision above, and the rejection of this new name in the architecture assessment, the target architecture and the migration roadmap of 2026-12-03. Every other rule stays. What the folder holds and what it may import do not change.

- **Moved:** the folder of all ten features and of the entities `case` and `session`. No export, component, file name, word or behaviour changed. Older amendments and reports keep the old paths.
- **Enforced:** the import rules and the lint block name `ui/`, and a folder `components/` in a feature or an entity is refused ([ADR 0003](0003-boundary-enforcement.md#amendment-2027-01-02-ui-in-place-of-components)).
- **Not part of this:** `packages/renderer/src/components` keeps its name.

## Amendment (2027-01-02): the structure of `approvals` is the standard

By the owner, after reading the code of `features/approvals`. It is the reference for every feature, entity and shared module of `apps/web`. The rules are in the [standard](../architecture/frontend/folder-and-coding-standard.md) and only there.

- **Decision.** Data takes one way: API → mapper → repository → hook → component. Two folder names are added, `mappers/` and `repositories/`. `api/` holds only HTTP requests. Query keys, `queryOptions` and every query and mutation are in `hooks/`. The feature has its own model where the server's shape is hard to use. One component stands in a file, and `apps/web` has no comments.
- **Reason.** A developer finds each step of a request in the same place in every feature. A component knows neither the cache nor the server's shape, so a change of the API ends in a mapper. Before, each feature decided again where its queries and mapping stand.
- **Price.** More files, and about 3.5 kB more script on the signed-in routes, because the navigation uses the waiting count of `approvals`.
- **Replaced:** in the decision above, `queryOptions` in `api/` and a stream as an example of `api/` for the new structure; in the amendment of 2026-12-30 on props, "Small props may stay inline" and `interface` for every named object shape: props are a named `interface`, other shapes a `type` with `Readonly<{ … }>`.
- **One by one.** `approvals` is done. Until its turn in the [roadmap](../architecture/frontend/refactoring-roadmap.md#5-what-comes-next), a folder keeps its old structure, and new code in it follows the old one.
- **Enforced** for the folders of one list ([ADR 0003](0003-boundary-enforcement.md#amendment-2027-01-02-rules-for-layered-folders)). Not enforced: one component per file, the shape of props, the absence of comments, and the settings of a mutation.
- **Open:** where a connection that stays open stands, and how a service reaches a repository. Both are decided with `auth` and `workspace`.
