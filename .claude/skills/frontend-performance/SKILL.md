---
name: frontend-performance
description: Measure and improve bundle size, rendering, loading, hydration, caching and runtime cost in the web app. Use for a performance problem or claim.
---

# Frontend performance

## Purpose

Change performance only on evidence, and show the numbers.

## When to use

A slow screen, a larger bundle, excess renders, a proposal that is justified by speed.

## Workflow

1. Name the metric and the page or interaction.
2. Measure the baseline. For bundles use the method in [audit F.2](../../../docs/frontend-stack-audit.md#f2-measured-bundle-impact): a production build and the gzip sizes of the page's scripts.
3. Find the cause before choosing a fix.
4. Make the smallest change.
5. Measure again the same way, in the same environment.
6. Record both numbers and what they don't cover.

## CaseLens conventions

- The root layout never reaches Axios, Zod or contracts (`web-layout-no-api-client`).
- `next/dynamic` only for measured heavy or route-specific code.
- No blanket memoization. The renderer re-renders only changed elements; keep its render-count tests.
- TanStack Query is the cache for server data; its defaults live in `shared/lib/providers.tsx`.
- Baselines are in [frontend architecture](../../../docs/frontend-architecture.md#performance).

## Upstream guidance

Read `.claude/skills/vercel-react-best-practices/SKILL.md` and the rule files it lists for candidate fixes.

## CaseLens overrides

- Ignore advice that moves data fetching to the server, adds Server Actions or route handlers, or adds another fetching library ([ADR 0009](../../../docs/adr/0009-frontend-stack.md)).
- A feature's `index.ts` stays its public entry even where a rule warns against barrel files.
- No inline script through `dangerouslySetInnerHTML`, whatever a rule shows. No tool catches it here.
- A package or `npx` tool a rule suggests is a dependency decision.
- Apply JavaScript micro-optimizations only to a measured hot path.

## Common mistakes

- Optimizing without a baseline, or comparing numbers from two environments.
- Measuring `next dev`.
- Adding memoization that adds code and no measured gain.

## Deliverables

Metric, method, before and after, the change, trade-offs and what was not measured.

## Official documentation

In `apps/web/node_modules/next/dist/docs/01-app/02-guides/`: `package-bundling.md`, `lazy-loading.md`, `production-checklist.md`. Online: [Web Vitals](https://web.dev/articles/vitals).
