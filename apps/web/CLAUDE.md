# apps/web

**The owner's current prompt comes first,** also before the rules below and the standards: [root rule](../../CLAUDE.md#the-owners-prompt-comes-first).

## This is not the Next.js you know

This version has breaking changes in APIs, conventions and file structure. Before you write Next.js code, read the relevant guide in `node_modules/next/dist/docs/` inside `apps/web` and heed deprecation notices. `next dev` writes the same warning into the ignored `AGENTS.md`, which Claude Code doesn't load in this repository.

## Rules

**Read the [folder and coding standard](../../docs/architecture/frontend/folder-and-coding-standard.md) before any frontend work.** It is the one place for data flow, folders, imports, style, names and tests, and this file does not repeat it. Client and server, behaviour: [frontend guide](../../docs/frontend-architecture.md). Stack: [ADR 0009](../../docs/adr/0009-frontend-stack.md).

- **The reference is `features/approvals`.** When you are unsure how something is written, look there.
- **The other folders wait for their turn** in the [roadmap](../../docs/architecture/frontend/refactoring-roadmap.md#5-what-comes-next). Until then new code in them follows their old structure ([differences](../../docs/architecture/frontend/folder-and-coding-standard.md#16-folders-that-wait-for-their-turn)). Don't refactor one on the side.
- A file moves only with the owner's approval, and its dependency rule, planted violation and tests that read it by path move with it. Another folder name, or a file that fits nowhere, needs the owner's decision.

### Other rules

- Imports flow `app` → `features` → `entities` → `shared`. `entities/` holds `person`, `policy`, `case` and `session`; only `session` has a `rules.ts`.
- Reach a feature through `@/features/<name>`, and an entity through `@/entities/<name>` or, for pure code, `@/entities/<name>/rules`. There are no other barrels. Imports between features are a list that only shrinks; a new one needs the owner's approval.
- There are no layers `domain/`, `application/` or `infrastructure/`; `tests/repo/src/web-conventions.test.ts` refuses them.
- The server alone decides permissions, limits, money and execution. A web rule is for display and workflow.
- Use `@/` for anything that leaves the folder, never `../../`.
- Files in the root-layout chain import the specific file, so Axios and Zod stay out of it.
- Pages and layouts are Server Components. Put `'use client'` on the smallest component that needs it.
- Server data comes through TanStack Query and `httpClient` of `shared/api`, the only folder that imports Axios. Live run state comes from the event stream through the renderer's sequencer. Only `shared/sse` constructs an `EventSource`.
- No route handlers, `app/api/` or Server Actions.
- Use the types inferred in `@caselens/contracts`. Import `@caselens/catalog` for types only.
- Shared code only once there is a second consumer.
- A story stands beside its component, and a catalog component's story in `.storybook/stories/catalog/`. Every shared or catalog component needs one ([standard](../../docs/architecture/frontend/folder-and-coding-standard.md#stories)).

## Tests

Colocated `*.test.ts(x)` with Testing Library. Stub `fetch`; fake `EventSource` with `features/workspace/testing/fake-event-source.ts`; MSW is not used. End-to-end tests live in `tests/e2e`.
