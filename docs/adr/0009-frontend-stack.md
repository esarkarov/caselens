# ADR 0009 — Frontend stack

- Status: Accepted (2026-12-01). Records the approved Stage A [frontend stack audit](../frontend-stack-audit.md). Deviates from PRD 5.4 and clarifies [ADR 0008](0008-generative-ui-runtime.md).

## Context

The audit checked every frontend package against the PRD, ADRs 0002–0008 and the registry. The stack fits and needs no upgrades or removals. What was missing was four patterns: typed API calls, query lint rules, an SSE hookup and URL-state conventions. This ADR records what was kept, what was added and what waits for a trigger.

## Decision

### Stack kept as-is

Next.js 16.4.6, React 19.3.1, `radix-ui` 1.8.1, Tailwind CSS 4.3.5, TanStack Query 5.108.4, Vitest 5.1.2 with jsdom and Testing Library, and TypeScript 6.0.3 ([ADR 0004](0004-runtime-and-versions.md)). Each is pinned at npm `latest` except TypeScript. Each covers one responsibility, with no overlap and a single Radix copy (audit A.1, A.2). Server state belongs to TanStack Query and surface state to the renderer store (ADR 0008). There is no other global client store.

**Rejected** (audit F.3 gives one reason each): shadcn/ui, Base UI, React Aria, Ark, CVA, clsx, tailwind-merge, CSS Modules, `@tailwindcss/typography`, Zustand, Server Actions and route-handler BFFs, TanStack Form, ECharts, Motion, Sonner, Vitest browser mode, `eslint-plugin-jsx-a11y`, Husky, lint-staged, commitlint, Changesets, `@next/bundle-analyzer`, `web-vitals`, the Better Auth browser client, `@microsoft/fetch-event-source` and `eventsource-parser`. Most would add a second system next to one that already exists, or would break a boundary rule.

### Added now

- **`@tanstack/eslint-plugin-query` 5.108.4** sits in `@caselens/config`, at the same version as `@tanstack/react-query`. Its `flat/recommended` rules apply to `apps/web` only, because no other package uses TanStack Query.
- **Typed API layer** in `apps/web/src/shared/api-client`, with no new dependency:
  - `apiGet(path, schema, init?)` and `apiSend(method, path, body, schema, idempotencyKey?)` take any `{ parse(input: unknown): T }`, so contracts schemas work without a direct `zod` dependency in the web app.
  - `apiSend` allows only the non-GET methods the API serves (today `POST`). The method union grows with the routes.
  - `ApiError` carries `code` and `issues` from `ErrorEnvelope`. A body that is not an envelope, such as a Better Auth error, gives `code: null`.
  - A response that fails its schema throws `ApiContractError`. `Providers` never retries it.

### Data fetching: supersedes PRD 5.4

PRD 5.4 says "server components for the shell and lists". **This ADR supersedes that wording.** Server Components render layouts, navigation and static chrome only. Lists are fetched in the browser with TanStack Query (audit D.2), for three reasons:

1. An RSC fetch to Fastify needs an absolute API origin at runtime. Only `next.config.ts` may read the environment (`caselens/env-access`), and it bakes the origin into the rewrites at build time.
2. In production `/api` bypasses Next.js ([ADR 0006](0006-sse-same-origin.md)). Fetching on the server would add a Next→API hop that carries the user's cookie, which is the BFF the fixed decisions rule out.
3. Queue and approval lists must react to `approval.updated` and to mutations, so they need the client Query cache anyway.

Escape hatch: if Phase 7 measures a slow LCP, prefetch on the server with `prefetchQuery` and hand over with `HydrationBoundary`. That is a documented TanStack pattern and needs no new dependency.

### SSE: clarifies ADR 0008

ADR 0008 says the renderer "does no networking", while its Consequences section puts "the SSE client" in the renderer. Both hold: **the web app owns the `EventSource`** (`shared/sse`, Phase 5) and injects it into the renderer's sequencer as an `EventSourceLike`. The text of ADR 0008 is unchanged.

Native `EventSource` is used, with these requirements (audit D.8):

- **Initial resume.** The first connection cannot set `Last-Event-ID`, so it resumes with `?after=<seq>`. The browser sends `Last-Event-ID` on its own reconnects, and the server prefers the header when both are present.
- **Stopping reconnects.** The server answers `204` to stop the browser reconnecting. When `error` fires with `readyState === CLOSED`, the client calls `/me` to tell an expired session (401) from an outage.
- **Buffering.** Streams send `Cache-Control: no-cache, no-transform` (with the other headers in ADR 0006). A Playwright test runs the stream against `next start`, not only `next dev`.

### Adding packages: the release-age hazard

pnpm 12's default `minimumReleaseAge` gate (24 hours, ADR 0004) stays on. `pnpm add <pkg>@<version younger than the gate>` succeeds and silently writes a `minimumReleaseAgeExclude` entry into `pnpm-workspace.yaml`. Therefore:

- Add a package by name, or by a version that is already older than the gate.
- After every add, check that `pnpm-workspace.yaml` is unchanged, and revert any entry that appears.
- Re-check release ages on the day of install. The "newest eligible" version moves daily.

### Deferred and optional

| Item                                                                    | Trigger                                                       |
| ----------------------------------------------------------------------- | ------------------------------------------------------------- |
| `msw`, `@testing-library/user-event` in `apps/web`                      | The first feature `queries.ts`                                |
| `shared/sse` and the injected `EventSourceLike`                         | Phase 5                                                       |
| 401 redirect, QueryCache `onError`, `useMe`, query-key factories        | The first product screen                                      |
| `shared/ui` Radix wrappers; `error.tsx`, `not-found.tsx`, `loading.tsx` | Phase 6 screens                                               |
| `zod` as a direct web dependency (same pin as contracts)                | A web schema that contracts should not own                    |
| `@tanstack/react-table`, `recharts`, `lucide-react`                     | A screen issue that needs column sorting, a chart or icons    |
| `@tanstack/react-query-devtools`                                        | Debugging cache and invalidation in Phases 5–6                |
| `server-only`                                                           | The first server-only module in the web app (PRD 7.5.5)       |
| `@theme` tokens, coverage thresholds, bundle budgets                    | Phase 7                                                       |
| `nuqs`, `react-hook-form`, React Compiler, Storybook, TypeScript 7      | A dynamic form, a measured need, or typescript-eslint support |

## Consequences

- PRD 5.4 and this ADR differ on purpose. Revisiting it means measuring LCP first and using the escape hatch, not moving fetching to the server wholesale.
- Feature `queries.ts` files call `apiGet`/`apiSend` with contracts schemas. Response shapes are checked at runtime in the browser, and the Zod chunk this costs (about 32.5 KB gzip, audit F.2) is shared and cached across routes.
- Phase 5 must add the `?after=` resume and the `204` stop to the API's event stream.
