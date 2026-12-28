# apps/web

## This is not the Next.js you know

This version has breaking changes in APIs, conventions and file structure. Before you write Next.js code, read the relevant guide in `node_modules/next/dist/docs/` inside `apps/web` and heed deprecation notices. `next dev` writes the same warning into the ignored `AGENTS.md`, which Claude Code doesn't load in this repository.

## Rules

Layout, naming and imports: [frontend architecture](../../docs/frontend-architecture.md). Layers: [ADR 0015](../../docs/adr/0015-frontend-layers.md). Stack: [ADR 0009](../../docs/adr/0009-frontend-stack.md).

- Imports flow `app` → `features` → `entities` → `shared`. `entities/` holds `person`, `policy`, `case` and `session`; only `session` has a `rules.ts`.
- Reach a feature through `@/features/<name>`, and an entity through `@/entities/<name>` or, for pure code, `@/entities/<name>/rules`. There are no other barrels. Imports between features are a list that only shrinks; a new one needs the owner's approval.
- A plain module of a feature imports no React, TanStack Query, `shared/ui` or component. Only `workspace` has `domain/`, `application/` and `infrastructure/`; `approvals` gets them later.
- The server alone decides permissions, limits, money and execution. A web rule is for display and workflow.
- Use `@/` for anything that leaves the folder, never `../../`.
- Files in the root-layout chain import the specific file, so Axios and Zod stay out of it.
- Pages and layouts are Server Components. Put `'use client'` on the smallest component that needs it.
- Server data comes through TanStack Query and `shared/api-client`. Live run state comes from the event stream through the renderer's sequencer. Only `shared/sse` constructs an `EventSource`.
- No route handlers, `app/api/` or Server Actions.
- A feature holds what it needs, with `index.ts` as its public entry: `components/`, `queries.ts` (split into `<resource>-queries.ts` only when several resources make it hard to read), `use-<x>.ts` for other hooks, and modules named for what they do, never `utils`, `helpers`, `types` or `services`.
- Use the types inferred in `@caselens/contracts`. Import `@caselens/catalog` for types only.
- Shared code only once there is a second consumer.

## Tests

Colocated `*.test.ts(x)` with Testing Library. Stub `fetch`; fake `EventSource` with `features/workspace/fake-event-source.ts`; MSW is not used. End-to-end tests live in `tests/e2e`.
