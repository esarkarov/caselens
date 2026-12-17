# @caselens/web

Next.js App Router application (React 19, Tailwind CSS 4, TanStack Query).

| Path                             | Role                                                                                                                                                                                                                          |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`                       | Routes and layouts only: `/`, `(auth)/sign-in`, `(app)/cases`, `(app)/cases/[caseId]`, `(app)/cases/[caseId]/log`, `(app)/approvals`, `(app)/audit`, `(app)/usage`; the `(app)` shell layout, `error.tsx` and `not-found.tsx` |
| `src/app/dev/components/`        | Development-only component gallery (`page.dev.tsx`, stub loaders, interaction log)                                                                                                                                            |
| `src/features/*`                 | `approvals`, `audit`, `auth`, `cases`, `navigation`, `usage`, `workspace`; settings is README-only                                                                                                                            |
| `src/shared/api-client`          | `apiFetch`, `apiGet`, `apiSend`, `ApiError`, `ApiContractError`, `deniedReasonOf` for `/api/v1` (Axios)                                                                                                                       |
| `src/shared/sse`                 | `openEventSource`, the only place that constructs an `EventSource`                                                                                                                                                            |
| `src/shared/lib/providers.tsx`   | Client `Providers` component (TanStack `QueryClientProvider`)                                                                                                                                                                 |
| `src/shared/lib/action-words.ts` | Plain words for actions and denial reasons                                                                                                                                                                                    |
| `src/shared/ui`                  | `Button`, `Modal`, `ReasonDialog`, `Notice` and `RequestProblem`, imported by file                                                                                                                                            |

Layout, naming and import rules: [docs/frontend-architecture.md](../../docs/frontend-architecture.md). Imports flow `app` → `features` → `shared`. `@/` maps to `src/` (`tsconfig.json` `paths`) and is used for every import that leaves the current feature or shared folder; `../../` is a lint error. A feature is imported only through its `index.ts`.

Component model: Server Components for layouts and static chrome; the navigation inside the `(app)` shell is a small client component that reads the role from `/me` and lists only the routes that role can use. `error.tsx` and `not-found.tsx` show generic text only. Lists and other server data are fetched in the browser with TanStack Query through `shared/api-client`, whose transport is a private Axios instance on the `fetch` adapter ([ADR 0009](../../docs/adr/0009-frontend-stack.md), amendment). The surface store comes from `@caselens/renderer`.

`/api/*` is rewritten to the Fastify API (`CASELENS_API_ORIGIN`, default `http://127.0.0.1:4000`). The rewrite list is computed when `next dev`/`next build` starts, so the variable must be set at build time. See [Spike D](../../docs/spikes/d-sse-same-origin.md).

May import `@caselens/renderer`, `@caselens/contracts`, and `@caselens/catalog` (type-only). Never `apps/api`, `@caselens/agent`, `@caselens/db`.

The gallery route uses the `.dev.tsx` page extension, which `next.config.ts` registers only for `next dev` (`PHASE_DEVELOPMENT_SERVER`). Production builds don't contain it, so it answers 404. It isn't linked from any page and makes no API calls. `globals.css` adds `@source` for `packages/renderer/src` so that Tailwind generates the renderer's classes.

Scripts: `pnpm dev` (port 3000), `pnpm build`, `pnpm start`, `pnpm test`, `pnpm typecheck` (`next typegen && tsc`), `pnpm lint`.
