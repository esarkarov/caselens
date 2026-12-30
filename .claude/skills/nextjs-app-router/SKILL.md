---
name: nextjs-app-router
description: Build or change routes, layouts and Server or Client Components in apps/web. Use before writing App Router code.
---

# Next.js App Router

## Purpose

Write App Router code that matches the installed Next.js version and the CaseLens web architecture.

## When to use

Pages, layouts, routing, loading and error states, `next.config.ts`, or a decision between Server and Client Components.

## Workflow

1. Read the guide for the feature in `apps/web/node_modules/next/dist/docs/`. It matches the installed version; memory may not.
2. Keep the page thin: it renders a feature component from `@/features/<name>`.
3. Decide per component whether it needs state, effects or browser APIs. Only that one gets `'use client'`.
4. Fetch in the browser with TanStack Query and `shared/api-client`: the component calls `useQuery` with the options from `api/`, or a query hook that adds behaviour ([standard](../../../docs/architecture/frontend/folder-and-coding-standard.md#hooks)).
5. Handle loading, empty, error, signed-out and not-found states.
6. Test behaviour, then run `pnpm --filter @caselens/web build` for routing or config changes.

## CaseLens conventions

- Stack and data fetching: [ADR 0009](../../../docs/adr/0009-frontend-stack.md) with its amendments.
- Folders and names: [web architecture](../../../docs/architecture/frontend/README.md). Imports and rendering: [frontend guide](../../../docs/frontend-architecture.md).
- `/api` is rewritten to Fastify. Only `next.config.ts` reads the environment, and no `NEXT_PUBLIC_*` variable is used.
- Files in the root-layout chain import specific files, so Axios and Zod stay out of it.
- Dynamic segments are `[camelCase]`.

## CaseLens overrides

The Next.js documentation recommends patterns this repository has decided against. The records win.

- No data fetching in Server Components, no `use cache` for product data.
- No Server Actions, `'use server'`, route handlers or `app/api/`. Nothing lints `'use server'`, so check it yourself.
- No backend-for-frontend layer, even where a guide suggests one.

## Common mistakes

- `'use client'` on a page or layout.
- An effect that fetches, next to TanStack Query.
- Deep imports into a feature from `app/`.
- APIs or file conventions from an older Next.js version.

## Deliverables

Routes and components changed, the server/client decision for each new component, tests, and build output when routing or configuration changed.

## Official documentation

In `apps/web/node_modules/next/dist/docs/app/`: `getting-started/server-and-client-components.md`, `getting-started/error-handling.md`, `api-reference/`. Online: [App Router](https://nextjs.org/docs/app).
