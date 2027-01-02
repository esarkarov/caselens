# apps/web

**The owner's current prompt comes first,** also before the rules below and the standards: [root rule](../../CLAUDE.md#the-owners-prompt-comes-first).

## This is not the Next.js you know

This version has breaking changes in APIs, conventions and file structure. Before you write Next.js code, read the relevant guide in `node_modules/next/dist/docs/` inside `apps/web` and heed deprecation notices. `next dev` writes the same warning into the ignored `AGENTS.md`, which Claude Code doesn't load in this repository.

## Rules

Read these before any frontend work. Folders, responsibilities and names: [web architecture](../../docs/architecture/frontend/README.md) and its [standard](../../docs/architecture/frontend/folder-and-coding-standard.md). Imports, client and server, behaviour: [frontend guide](../../docs/frontend-architecture.md). Stack: [ADR 0009](../../docs/adr/0009-frontend-stack.md).

### Where a file goes

Every feature and entity has the folders below. A file moves only with the owner's approval ([rules for a move](../../docs/architecture/frontend/refactoring-roadmap.md)).

- `ui/`: React components. A folder `components/` is refused.
- `hooks/`: code that needs React, query and mutation hooks included.
- `api/`: communication with the server: request functions, streams, query keys, `queryOptions`. No hook, no component, nothing directly from React.
- `services/`: a workflow of several operations that share guarded state, without React, and the factory `create-*.ts` that connects it to the requests. Features only, and only by its [criterion](../../docs/architecture/frontend/folder-and-coding-standard.md#services).
- `models/`: application, view and state types. Wire types stay in contracts.
- `schemas/`: runtime validation.
- `constants/`: stable named values.
- `utils/`: cohesive, pure helper functions and short browser functions, also when only one feature uses them. No connection, timer, stored state or request flow. Not a default place.
- `config/`: actual configuration.
- `testing/`: test doubles, helpers that several tests use, feature-wide tests. Production code never imports it. A normal test stays beside its file.

No feature stays flat: only `index.ts`, `README.md` and files the owner approved by name stay at its root. Entities follow the same rules, with `index.ts` and `rules.ts` at the root. One real file is enough for a folder; create no empty one. `tests/repo/src/web-conventions.test.ts` checks every folder in `features/` and `entities/`, a new one included. Another folder name, or a file that fits nowhere, needs the owner's decision.

A change that moves a file also moves its protection: the dependency rule, its planted violation and every test that reads the file by path.

### Other rules

- Imports flow `app` → `features` → `entities` → `shared`. `entities/` holds `person`, `policy`, `case` and `session`; only `session` has a `rules.ts`.
- Reach a feature through `@/features/<name>`, and an entity through `@/entities/<name>` or, for pure code, `@/entities/<name>/rules`. There are no other barrels. Imports between features are a list that only shrinks; a new one needs the owner's approval.
- There are no layers `domain/`, `application/` or `infrastructure/`; the same test refuses them.
- The server alone decides permissions, limits, money and execution. A web rule is for display and workflow.
- Use `@/` for anything that leaves the folder, never `../../`.
- Files in the root-layout chain import the specific file, so Axios and Zod stay out of it.
- Pages and layouts are Server Components. Put `'use client'` on the smallest component that needs it.
- Server data comes through TanStack Query and `shared/api-client`. A component calls `useQuery` with the options from `api/`; a query hook exists only if it adds behaviour ([standard](../../docs/architecture/frontend/folder-and-coding-standard.md#hooks)). Live run state comes from the event stream through the renderer's sequencer. Only `shared/sse` constructs an `EventSource`.
- No route handlers, `app/api/` or Server Actions.
- Use the types inferred in `@caselens/contracts`. Import `@caselens/catalog` for types only.
- Shared code only once there is a second consumer.
- A story stands beside its component, and a catalog component's story in `.storybook/stories/catalog/`. Every shared or catalog component needs one ([standard](../../docs/architecture/frontend/folder-and-coding-standard.md#stories)).

## Tests

Colocated `*.test.ts(x)` with Testing Library. Stub `fetch`; fake `EventSource` with `features/workspace/testing/fake-event-source.ts`; MSW is not used. End-to-end tests live in `tests/e2e`.
