# Web architecture decision

**Status:** Approved by the owner, 28 December 2026. Recorded in [ADR 0016](../../adr/0016-web-responsibility-folders.md).
**Supersedes:** the feature-internal layers `domain/`, `application/` and `infrastructure/` of [ADR 0015](../../adr/0015-frontend-layers.md).
**Today:** the migration is in progress; the roadmap names the [finished slices](refactoring-roadmap.md#finished-slices). This document describes the target; the [roadmap](refactoring-roadmap.md) says how the code gets there.

## 1. Summary

The web app uses a **feature-based architecture organised with vertical slices**, a small shared foundation, and Atomic Design only where it helps reusable UI.

Code is organised by business capability and ownership first. Inside a feature, every file belongs to a folder that names its technical responsibility. Clean Architecture and Hexagonal Architecture folder layers are not used.

## 2. Selected approaches

| Approach                   | Decision              | Application                                                                                                                |
| -------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Feature-based architecture | Primary               | Each business capability owns its UI, hooks, API code, models, schemas, constants and helpers                              |
| Vertical slices            | Adopt                 | Group code around a cohesive workflow where that improves cohesion. No slice for every small operation                     |
| Atomic Design              | Selective             | Only in `shared/ui/`, and only where the sorting adds clarity                                                              |
| Clean Architecture         | Principles only       | Separation of concerns and dependency direction, without `domain/`, `application/` and `infrastructure/`                   |
| Hexagonal Architecture     | Case by case          | A local port or adapter for a genuinely complex workflow or external boundary, with the owner's approval                   |
| Domain-Driven Design       | Concepts, selectively | Domain language, ownership and bounded contexts. No entity classes, repositories or aggregates without a demonstrated need |

## 3. Top level

```text
apps/web/src/
├── app/        Next.js App Router: routes, layouts, metadata, boundaries
├── features/   product capabilities and user workflows
├── entities/   business concepts that several features use
└── shared/     technical and UI foundations without product ownership
```

Imports flow `app` → `features` → `entities` → `shared`; a level may skip the ones between. Nothing imports a level above it.

- `app/` integrates the framework and composes features. Business code belongs in `features/`.
- `shared/` is no dumping ground.
- Imports between features are the five that exist today: `workspace` to `auth` and `navigation`, `audit` to `navigation`, `auth` to `navigation`, `navigation` to `approvals`. The list may only get shorter. For a real need, first ask whether the code is an entity, a shared capability or composition for `app/`. Don't create an entity only to pass a boundary rule.

## 4. Features

These rules hold in every feature: `approvals`, `audit`, `auth`, `cases`, `navigation`, `policies`, `settings`, `usage` and `workspace`.

1. Every feature is audited file by file and gets its own target structure.
2. Every source file belongs to a folder that names its responsibility:

   ```text
   features/<feature>/
   ├── index.ts      public entry
   ├── README.md
   ├── components/   React components of the feature
   ├── hooks/        React hooks, query and mutation hooks included
   ├── api/          communication with the server, query keys and query options
   ├── models/       application, view and state types
   ├── schemas/      runtime validation
   ├── constants/    stable named values
   ├── utils/        cohesive, pure helper functions and short browser functions
   ├── config/       actual configuration
   └── testing/      test doubles, shared test helpers, feature-wide tests
   ```

3. No implementation module stays at the root of a feature. Only `index.ts`, `README.md` and files that the owner approved by name may stay there.
4. A folder exists because a real file belongs in it. One file is enough. There are no empty folders and no folders that only make features look alike.
5. The principles are the same in all features. The number of folders depends on the responsibilities a feature really has.
6. A feature or file that is proposed to stay as it is needs a concrete reason and the owner's approval.

A new folder name needs the owner's approval. `domain/`, `application/`, `infrastructure/`, `ports/`, `adapters/` and `use-cases/` are not used.

### Vertical slices inside a feature

A feature with several cohesive workflows may group them in capability folders, each with the responsibility folders it needs. For `workspace` the audit shows at least two target trees, one with capability folders and one without, with their advantages, and recommends one. The owner chooses. The two schemes are never mixed for the same files.

### Depth

At most four folders count inside `src/`; route groups don't count. A capability folder with responsibility folders fits (`features/workspace/<capability>/components/`). A further group below that does not.

## 5. Entities

`case`, `person`, `policy` and `session` stay. The audit checks the owner, the contents and the consumers of each.

- The folder rules of section 4 apply to entities too. Only `index.ts`, `README.md` and, where it exists, `rules.ts` stay at the root.
- `rules.ts` is a second public entry with pure code only. Only `session` has one. An entity gets one only for a real dependency boundary, and the two entries never export the same name.
- An entity holds what is genuinely shared about a concept. It is no second feature and owns no screen or workflow.
- An entity imports no feature and no other entity. If a real need appears, report it and ask.
- Features use the public entries, never private files.
- Wire contracts stay in `@caselens/contracts` and are not copied.

## 6. Shared code

The possible categories are `api-client/`, `config/`, `constants/`, `hooks/`, `sse/`, `ui/` and `utils/`. A category exists only when real files justify it.

`lib/` is a catch-all and is not renamed as a whole. The audit proposes a home for **every** file in `shared/`, the providers and the theme included, and the owner approves it. Business words, rules and calculations of a feature don't move to `shared/` because they are pure or used twice; ownership decides.

## 7. Atomic Design

- It supports the feature structure and applies only in `shared/ui/`.
- `atoms/` may hold small independent primitives such as Button, Input, Badge and Label. `molecules/` may hold reusable compositions such as FormField or SearchInput. `organisms/` needs a genuine, reusable, complex composition.
- Not every shared component has to be sorted. `shared/ui/` may stay flat where that is clearer.
- No component moves or gets a new name only to match these terms, and no feature component becomes shared UI for that reason. `ApprovalCard` and `CaseHeader` stay in their features.
- The audit lists every shared component with a recommendation and a reason.

## 8. Separation of concerns

- Components render and coordinate user interaction. They hold no transport detail.
- Hooks connect React to state, queries and browser features. Code that needs React goes in `hooks/`.
- `api/` manages communication with the server, also when the transport is passed in as an argument. The session stream is the example.
- Models describe application, view and state types. Schemas validate untrusted input. Constants hold stable named values.
- Utils are cohesive, pure helper functions and short browser functions. They hold no connection, timer, stored state or request flow. `utils/` is not the default for a file that fits nowhere else.

The audit proposes a place for `send-command.ts`, `session-end.ts` and similar files one by one, with a reason, and the owner approves each.

These are responsibilities, not one file per function. Extract a module when it has its own responsibility, several consumers, independent test value or a separate reason to change.

## 9. Data and state

- TanStack Query holds server state. Query and mutation hooks are in `hooks/`; request functions, keys and options are in `api/`.
- `api/` may import `queryOptions` and types from TanStack Query. It imports no hook, no component and nothing directly from React.
- Query keys and options have one owner and keep their values unless a change is approved.
- No wrapper around a trivial query that adds nothing.
- The address holds shareable filters, tabs and steps. Components hold short-lived UI state. The stream and renderer state keep their owners ([ADR 0012](../../adr/0012-browser-session-stream.md)).
- No global state library without a concrete problem and the owner's approval. No fetching in `useEffect`.

## 10. Next.js

The installed Next.js version and its documentation in `apps/web/node_modules/next/dist/docs/` are authoritative. Read them before changing `app/` or a client boundary.

- Route files stay in `app/` and compose features.
- Server Components are the default. `'use client'` goes on the smallest component that needs it.
- No Server Actions, route handlers, server-side data fetching or caching change comes with a folder change ([ADR 0009](../../adr/0009-frontend-stack.md)).

## 11. Names

The folder shows the role, so a file name normally has no extra suffix: `api/session.ts`, not `api/session.api.ts`. A suffix needs a reason. The rules are in the [standard](folder-and-coding-standard.md#8-naming).

## 12. Public entries

- Each feature has an `index.ts`, and other code reaches the feature only through it. No other barrels are added.
- `shared/` never imports `app/`, `features/` or `entities/`.
- There are no import cycles.

## 13. Server authority

The server alone decides permissions, limits, money and execution. A web rule guides display and workflow and must survive being wrong. Idempotency, conflict handling, safe retries, uncertain outcomes, the audit trail, a person's typed reasons and the server's refusals keep their behaviour.

## 14. Forms

React Hook Form and Zod are approved for the usage range, the audit filters and sign-in. This is a later step after the folder migration, with its own approval for the packages. The schemas then go into `schemas/`.

## 15. Tests and enforcement

- Structural work keeps every existing assertion. Large tests are not split or deleted to be shorter.
- A test stays beside its file. Test doubles, helpers that several tests use and feature-wide tests go in `testing/`. Production code never imports from `testing/`.
- **A batch that moves a file also moves its protection.** The dependency rule, its planted violation and every test that reads the file by path change in the same batch. No file may lose a rule without the owner's approval.
- **From the first batch on, a check enforces that a finished feature has only approved files at its root.** It covers the finished features and grows with each batch.
- The rules for `domain/`, `application/` and `infrastructure/` in `.dependency-cruiser.cjs` are temporary protection and no reason to keep those folders. The batch that empties such a folder replaces its rule.

## 16. Not part of this decision

Product or visual changes; API, database, contracts, catalog or renderer changes; new state management or dependencies; changes to behaviour, authorization, money or limits; an automatic reversal of the earlier refactoring.
