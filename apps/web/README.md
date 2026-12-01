# @caselens/web

Next.js App Router application (React 19, Tailwind CSS 4, TanStack Query).

| Path                           | Role                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| `src/app/`                     | Routes and layouts only (`layout.tsx`, placeholder `page.tsx`)                         |
| `src/app/dev/components/`      | Development-only component gallery (`page.dev.tsx`, stub loaders, interaction log)     |
| `src/features/*`               | README-only feature slices (auth, cases, workspace, approvals, audit, usage, settings) |
| `src/shared/api-client`        | `apiFetch(path, parse)` — typed fetch wrapper for same-origin `/api/v1`                |
| `src/shared/lib/providers.tsx` | Client `Providers` component (TanStack `QueryClientProvider`)                          |
| `src/shared/ui`                | Future Radix-based primitives                                                          |

Component model: Server Components by default (shell, lists); Client Components only where interaction is needed (the workspace). A future `useSyncExternalStore` surface store comes from `@caselens/renderer`.

`/api/*` is rewritten to the Fastify API (`CASELENS_API_ORIGIN`, default `http://127.0.0.1:4000`). The rewrite list is computed when `next dev`/`next build` starts, so the variable must be set at build time. See [Spike D](../../docs/spikes/d-sse-same-origin.md).

May import `@caselens/renderer`, `@caselens/contracts`, and `@caselens/catalog` (type-only). Never `apps/api`, `@caselens/agent`, `@caselens/db`.

The gallery route uses the `.dev.tsx` page extension, which `next.config.ts` registers only for `next dev` (`PHASE_DEVELOPMENT_SERVER`). Production builds don't contain it, so it answers 404. It isn't linked from any page and makes no API calls. `globals.css` adds `@source` for `packages/renderer/src` so that Tailwind generates the renderer's classes.

Scripts: `pnpm dev` (port 3000), `pnpm build`, `pnpm start`, `pnpm test`, `pnpm typecheck` (`next typegen && tsc`), `pnpm lint`.
