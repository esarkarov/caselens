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

## Design system and fonts (M10)

- Tokens, themes and the `cl-theme` cookie: [frontend architecture](../../docs/frontend-architecture.md#design-system-foundation-added-2026-12-24-ui-milestone-m10). The gallery has a theme choice and a shared-components section.
- `fonts/` holds the font files and their OFL licences, copied unchanged (`.gitattributes` marks `*.woff2` binary). It sits outside `src/`, whose naming test refuses the files' names. `src/app/fonts.ts` loads them with `next/font/local`; the policy allows `font-src 'self'` and nothing more, so since M10 the overlay's fonts need no development addition.

## Content-Security-Policy and headers (P7-S4)

- `src/proxy.ts` gives every document a policy with a new nonce (`src/content-security-policy.ts`); Next.js stamps that nonce on its own scripts. It sets headers only (`web-proxy-headers-only`, ESLint `caselens/web-proxy`) and never runs for `/api/`, static files or prefetches. The root layout awaits `connection()`, so every page renders per request and no document is cached.
- `next.config.ts` sends `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY` and `Permissions-Policy` on every path but `/api/`, and tells the proxy through `compiler.defineServer` whether it runs under `next dev`, which alone adds `'unsafe-eval'`, inline styles and the overlay's fonts.
- `src/instrumentation-client.ts` runs before the app in the browser: it turns Zod's `new Function` off (`jitless`) and gives Radix's style element the page's nonce.
- Policy, violations fixed and measurements: [ADR 0014 status note](../../docs/adr/0014-phase-7-security-observability.md#status-note-2026-12-24-p7-s4-built-d4).

### When a new library breaks the policy

1. Run `pnpm test:e2e`: every test fails on a `securitypolicyviolation` and prints its directive, blocked source and page. Find the code that does it in the chunk named.
2. Fix it at the source: give the library the nonce if it takes one (as Radix through `__webpack_nonce__`), turn the feature off (as Zod's `jitless`), or load the resource from the app itself.
3. If it truly needs more, add the narrowest source to `contentSecurityPolicy` with its test in `content-security-policy.test.ts`, and record it in the ADR 0014 status notes. Never add `'unsafe-inline'` or `'unsafe-eval'` to `script-src` outside `next dev`, a host wildcard, `data:` for scripts, or a second policy that loosens the first.
