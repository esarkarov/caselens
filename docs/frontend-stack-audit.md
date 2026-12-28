# Frontend stack audit

- Date: 2026-12-01. Status: **Stage A proposal**. Nothing in this document has been applied.
- Scope: `apps/web`, `packages/renderer`, and the shared presets in `packages/config` that the web app uses.
- Sources: the PRD (3.4, 5.4, 6.1–6.3, 7, 8.3–8.4, 9, 10), ADRs 0002–0008, Spikes A and D, and the code at `1858402`.
- Evidence: `npm view` on 2026-12-01, and a throwaway copy of the repo (`git archive HEAD`, deleted afterwards). In the copy, candidates were installed with pnpm 12.23.0 under the default release-age gate, then checked with `pnpm peers check`, `tsc`, `next build`, Vitest and ESLint.
- **Note (2026-12-28):** the web folder structure in section D.1 is history. The [web architecture](architecture/frontend/README.md) replaces it ([ADR 0016](adr/0016-web-responsibility-folders.md)).

Labels: **verified** means it was run in the throwaway copy. **Registry only** means the peer ranges are read from npm and nothing was run. **Needs testing** means Stage B must prove it.

## Summary

The current stack fits the PRD and needs **no upgrades and no removals**. All 20 external frontend packages are pinned at npm `latest`, except TypeScript (blocked, see A.2). There is one Radix copy and no overlapping packages. The gaps are not libraries. They are four patterns that don't exist yet: a schema-driven API layer, an SSE hookup, query lint rules, and URL-state conventions.

| Class    | Count | Items                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Keep     | 24    | 20 external packages and 4 workspace packages (A.1)                                                                                                                                                                                                                                                                                                                                                    |
| Adopt    | 5     | `@tanstack/eslint-plugin-query`, `msw`, `@testing-library/user-event` in `apps/web`, and two no-dependency patterns: a typed API layer over `apiFetch` and native `EventSource`                                                                                                                                                                                                                        |
| Optional | 6     | `zod` (direct in web), `@tanstack/react-table`, `recharts`, `lucide-react`, `@tanstack/react-query-devtools`, `server-only`                                                                                                                                                                                                                                                                            |
| Defer    | 9     | `nuqs`, `react-hook-form` (+ resolvers), `@tanstack/react-virtual`, Playwright visual snapshots, coverage thresholds, Storybook, Lighthouse CI, `size-limit`, React Compiler                                                                                                                                                                                                                           |
| Reject   | 24    | shadcn/ui, Base UI, React Aria / Ark, CVA, clsx, tailwind-merge, CSS Modules, `@tailwindcss/typography`, Zustand, Server Actions/BFF, TanStack Form, ECharts, Motion, Sonner, Vitest browser mode, `eslint-plugin-jsx-a11y`, Husky + lint-staged, commitlint, Changesets, `@next/bundle-analyzer`, `web-vitals`, the Better Auth browser client, `@microsoft/fetch-event-source`, `eventsource-parser` |

## A. Current stack assessment

### A.1 Manifest check and responsibilities

The brief's dependency list matches the manifests, with these differences:

- `radix-ui` is the 1.8.1 umbrella package, not individual `@radix-ui/*` packages.
- `@testing-library/user-event` and `axe-core` are in `packages/renderer` only.
- Playwright and `@axe-core/playwright` live in `tests/e2e`.
- `@vitest/coverage-v8` and Prettier are root devDependencies.
- `zod` is **not** a direct dependency of `apps/web`. It reaches the web app only through `@caselens/contracts`.
- `@caselens/catalog` is a runtime dependency of `apps/web`, but `web-catalog-type-only` allows only type imports. That is harmless. Keep it.

| Package (pin)                                                           | Where         | Responsibility                                                                                                   | Verdict | Concerns                                                                                                                                                                                                                             |
| ----------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `next` 16.4.6                                                           | web           | App Router; `/api` rewrite in development; dev-only gallery through `pageExtensions`                             | Keep    | `next build` no longer prints route sizes. Use `next analyze` (I.2)                                                                                                                                                                  |
| `react` / `react-dom` 19.3.1                                            | web, renderer | UI runtime. `useSyncExternalStore` drives the surface store                                                      | Keep    | —                                                                                                                                                                                                                                    |
| `radix-ui` 1.8.1                                                        | web, renderer | Accessible primitives. The renderer uses `Tabs`. The web app declares it but doesn't import it yet (`shared/ui`) | Keep    | Both manifests pin the same version, and the lockfile resolves it once, so there is **no duplicate**. The umbrella brings in about 60 `@radix-ui/*` packages at install, but only the imported ones reach the bundle (measured, F.2) |
| `@tanstack/react-query` 5.108.4                                         | web           | Server state. `Providers` sets `staleTime` 30s and `retry` 1                                                     | Keep    | No query lint yet, so adopt the plugin (H)                                                                                                                                                                                           |
| `tailwindcss`, `@tailwindcss/postcss` 4.3.5; `postcss` 8.5.34           | web           | Styling. `@source` points at the renderer source (ADR 0008)                                                      | Keep    | No `@theme` tokens. The renderer hard-codes palette classes in `styles.ts` (B)                                                                                                                                                       |
| `typescript` 6.0.3                                                      | all           | Strict typing                                                                                                    | Keep    | Held below 7.0.2 (A.2)                                                                                                                                                                                                               |
| `vitest` 5.1.2, `jsdom` 31.0.1                                          | web, renderer | Unit and component tests                                                                                         | Keep    | jsdom has **no `EventSource`** (verified: `typeof window.EventSource === 'undefined'`). This shapes K                                                                                                                                |
| `@testing-library/react` 16.3.3, `/dom` 10.4.2, `/jest-dom` 8.0.0       | web, renderer | Component tests                                                                                                  | Keep    | —                                                                                                                                                                                                                                    |
| `@testing-library/user-event` 14.6.13, `axe-core` 4.14.1                | renderer      | Interaction tests and per-component axe checks                                                                   | Keep    | `apps/web` lacks `user-event` (G)                                                                                                                                                                                                    |
| `eslint` 10.16.0 (+ config presets)                                     | all           | Lint, including Next core-web-vitals and react-hooks 7                                                           | Keep    | No `jsx-a11y` (ADR 0004). axe covers accessibility instead                                                                                                                                                                           |
| `@types/react` 19.3.3, `@types/react-dom` 19.3.0, `@types/node` 26.6.11 | web, renderer | Types                                                                                                            | Keep    | —                                                                                                                                                                                                                                    |
| `@caselens/contracts`, `catalog`, `renderer`, `config`                  | web           | Schemas, catalog types, surface runtime, presets                                                                 | Keep    | Gate A freezes these public APIs. No proposal here touches them                                                                                                                                                                      |

### A.2 Pinned versus latest stable (registry, 2026-12-01)

**The gate is 24 h.** pnpm 12.23.0's default `minimumReleaseAge` rejected a package published about 7 h earlier, and its error message showed a cutoff of exactly 24 h. Spike A recorded the `ai` package being blocked when it was about 1.5 days old; this run did not reproduce that.

**Stage B hazard (verified):** `pnpm add <pkg>@<exact version younger than the gate>` **succeeds**. It silently writes a `minimumReleaseAgeExclude` entry into `pnpm-workspace.yaml`. Stage B must add packages by name only, or by eligible versions only, and must check that `pnpm-workspace.yaml` is unchanged afterwards.

| Package                                                                                | Pinned                            | Latest | Age of latest (days) | Blocker                                                                        |
| -------------------------------------------------------------------------------------- | --------------------------------- | ------ | -------------------- | ------------------------------------------------------------------------------ |
| typescript                                                                             | 6.0.3                             | 7.0.2  | 146                  | `typescript-eslint@8.74.0` peer `typescript <6.1.0` (unchanged since ADR 0004) |
| next / @next/eslint-plugin-next                                                        | 16.4.6                            | 16.4.6 | 22                   | —                                                                              |
| react, react-dom                                                                       | 19.3.1                            | 19.3.1 | 48                   | —                                                                              |
| radix-ui                                                                               | 1.8.1                             | 1.8.1  | 50                   | —                                                                              |
| @tanstack/react-query                                                                  | 5.108.4                           | same   | 8                    | —                                                                              |
| tailwindcss, @tailwindcss/postcss                                                      | 4.3.5                             | same   | 25                   | —                                                                              |
| postcss                                                                                | 8.5.34                            | same   | 4                    | —                                                                              |
| vitest, @vitest/coverage-v8                                                            | 5.1.2                             | same   | 6                    | —                                                                              |
| @testing-library/react / dom / jest-dom / user-event                                   | 16.3.3 / 10.4.2 / 8.0.0 / 14.6.13 | same   | 13–96                | —                                                                              |
| jsdom                                                                                  | 31.0.1                            | same   | 18                   | —                                                                              |
| eslint                                                                                 | 10.16.0                           | same   | 4                    | —                                                                              |
| @types/react / react-dom / node                                                        | 19.3.3 / 19.3.0 / 26.6.11         | same   | 6–83                 | —                                                                              |
| axe-core, @axe-core/playwright                                                         | 4.14.1                            | same   | 7–15                 | —                                                                              |
| @playwright/test                                                                       | 1.65.1                            | same   | 18                   | —                                                                              |
| prettier, typescript-eslint, eslint-plugin-react-hooks, zod, turbo, dependency-cruiser | current                           | same   | ≥ 4                  | —                                                                              |

There is nothing to upgrade. Outside the frontend, the install warns about two deprecated `@esbuild-kit/*` packages, which come from `drizzle-kit` (via `packages/db` and `better-auth`). That is a backend note.

## B. Recommended frontend stack

| Category                 | Package                                | Version                                           | Purpose and requirement                                                                                                                                                                                 | When                                   |
| ------------------------ | -------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Framework                | `next`, `react`, `react-dom`           | 16.4.6, 19.3.1                                    | Routes in 3.4, server-rendered shell (5.4)                                                                                                                                                              | Kept                                   |
| Primitives               | `radix-ui`                             | 1.8.1                                             | Keyboard and focus behaviour for the catalog and for product screens: Dialog for the reject reason, DropdownMenu for the user menu, Select for queue filters and member role, Tooltip, Toast (6.1, 9.6) | Kept                                   |
| Styling                  | `tailwindcss` + `@tailwindcss/postcss` | 4.3.5                                             | One styling system. Variant maps as typed `Record`s, plus `@theme` tokens later (D.3)                                                                                                                   | Kept                                   |
| Server state             | `@tanstack/react-query`                | 5.108.4                                           | Lists, dataset pages, approvals, `/me` (5.4)                                                                                                                                                            | Kept                                   |
| Surface state            | `@caselens/renderer` store             | workspace                                         | Per-node `useSyncExternalStore` (ADR 0008)                                                                                                                                                              | Kept                                   |
| Validation and API types | `@caselens/contracts` (Zod 4.6.7)      | workspace                                         | Response parsing, query params, form validation (L, D)                                                                                                                                                  | Kept; patterns in Immediate            |
| SSE                      | native `EventSource`                   | —                                                 | Run events, `approval.updated` (8.4)                                                                                                                                                                    | Phase 5 (Next)                         |
| Lint                     | `@tanstack/eslint-plugin-query`        | 5.108.4 (verified: ESLint 10, TS 6)               | Catches unstable clients, missing query-key deps and unstable query results                                                                                                                             | **Immediate**                          |
| Test: network mocks      | `msw`                                  | 3.0.8 (verified with Vitest 5 + jsdom)            | Feature tests for queue, approvals and members against `/api/v1` without stubbing `fetch` per test                                                                                                      | Next (first feature with `queries.ts`) |
| Test: interactions       | `@testing-library/user-event`          | 14.6.13 (already in the lockfile)                 | Keyboard-driven tests of product screens (9.6: approval keyboard-operable)                                                                                                                              | Next                                   |
| Icons                    | `lucide-react`                         | 1.84.0 (newest eligible; 1.85.0 is about 7 h old) | Primary-navigation icons, only if design wants them. Text labels are enough                                                                                                                             | Optional, Phase 6                      |
| Tables                   | `@tanstack/react-table`                | 9.3.1 (new major; verified TS 6 + build)          | Only if a screen needs client column sorting or visibility. The MVP pages on the server                                                                                                                 | Optional, Phase 6                      |
| Charts                   | `recharts`                             | 3.11.3 (verified build)                           | Only if the usage view (3.4) needs a trend chart. A table meets the requirement                                                                                                                         | Optional, Phase 6                      |
| Dev tools                | `@tanstack/react-query-devtools`       | 5.108.4                                           | Inspect cache and invalidation while building Phase 5–6                                                                                                                                                 | Optional                               |
| Server marker            | `server-only`                          | 0.0.1                                             | PRD 7.5.5, once the web app has its first server-only module                                                                                                                                            | Optional                               |

## C. Dependency changes

1. **Retain:** every package in A.1, at its current exact pin. This includes TypeScript 6.0.3 and `radix-ui` in both `apps/web` and `packages/renderer`.
2. **Introduce:**
   - Immediate: `@tanstack/eslint-plugin-query@5.108.4` in `packages/config` `dependencies`, which is where the other ESLint plugins live.
   - Next: `msw@3.0.8` and `@testing-library/user-event@14.6.13` as `apps/web` devDependencies.
   - Optional items (B) only when their screen is built and the screen's issue justifies them.
3. **Remove or replace:** none. Two possible removals were considered and rejected:
   - `radix-ui` in `apps/web`: unused today, but `shared/ui` needs it in Phase 6. Removing it and adding it back would churn the lockfile for nothing.
   - Moving `@caselens/catalog` to devDependencies: it is type-only, but changing it adds nothing.

## D. Recommended frontend architecture

### D.1 Application structure (unchanged; refines the README plans)

```
apps/web/src/
  app/                    routes only: (auth)/sign-in, (app)/cases, cases/[caseId], approvals, policies, audit, usage, settings
                          + error.tsx / not-found.tsx / loading.tsx per segment (Phase 6)
  features/<name>/        components/, queries.ts (query-key factory + hooks), index.ts, *.test.tsx
  shared/api-client/      apiFetch + typed helpers + ApiError (L)
  shared/sse/             EventSource hookup (K, Phase 5)
  shared/ui/              Radix-wrapped product primitives (Button, Dialog, Select, Toast) — never imported by renderer
  shared/lib/             Providers, URL-param helpers
```

### D.2 Rendering and data fetching

**Recommendation:** Server Components for layouts, navigation and static chrome. **Lists are fetched in the browser with TanStack Query.**

The PRD (5.4) says "Server components for the shell and lists". Server-side list fetching conflicts with three things in the repo:

1. An RSC fetch to Fastify needs an absolute API origin at runtime. Only `next.config.ts` may read env (`caselens/env-access`), and the origin is only baked into the rewrites at build time.
2. In production `/api` bypasses Next entirely (ADR 0006). Server-side fetching would add a Next→API hop that carries the user's cookie, which is effectively the BFF the brief rules out.
3. Queue and approval lists must react to `approval.updated` and to mutations, so they need the Query cache on the client anyway.

If Phase 7 measurements show a slow LCP, the escape hatch is `prefetchQuery` plus `HydrationBoundary`. That is a documented TanStack pattern and needs no new dependency. **This changes PRD wording and needs your decision** (see the chat summary).

### D.3 Component architecture and design system

- **Generated UI:** the 16 catalog components in `@caselens/renderer`, unchanged. They expose tokens and no classes, and Tailwind classes come only from enumerated maps.
- **Product UI:** `apps/web/src/shared/ui`. A handful of hand-written wrappers over `radix-ui`, using the same variant-map style as `renderer/src/components/styles.ts` (`Record<Variant, string>` plus a local `cx`).
- **No cross-imports.** The renderer never imports `shared/ui`, and web never deep-imports renderer internals (`public-entry-only`). A small amount of duplicated button classes is the accepted price of that boundary.
- **Later:** move the shared palette (sky, slate, tones) into Tailwind 4 `@theme` CSS variables in `globals.css`, so both sets of maps reference semantic tokens (`bg-accent`, `text-danger`). This touches renderer class strings, but not its API or any schema snapshot.

### D.4 State

| Kind              | Owner                                                                                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Server state      | TanStack Query, with one query-key factory per feature                                                                                                                                |
| Surface state     | Renderer store, fed by SSE (Phase 5)                                                                                                                                                  |
| Session/principal | `useMe()` query on `GET /api/v1/me` (`MeResponse`). No Context copy                                                                                                                   |
| URL state         | Queue filters (status, type, assignee), cursor, audit filters, usage range. Read with `useSearchParams`, parse with contracts schemas (`ListCasesQuery`), write with `router.replace` |
| Form state        | Local `useState` or uncontrolled `<form>` plus `FormData`                                                                                                                             |
| Ephemeral UI      | Component state and Radix internal state                                                                                                                                              |

There is no global client store: role-based nav comes from `useMe()` (3.4).

### D.5 Forms and validation

The MVP has small forms: sign-in, the reject reason, member role, and filters. The catalog `Form` and `DraftEditor` already live in the renderer.

- Validate with the same contracts schema the API uses (`Schema.safeParse(Object.fromEntries(formData))`). Map `issues[].path` to `aria-invalid` and `aria-describedby`.
- Show server `ErrorEnvelope.error.issues` the same way.
- Submit with `useMutation`, carrying an idempotency key (8.3).
- `react-hook-form` is deferred until a dynamic or multi-step form appears. Policy editing and invitations are post-MVP (Phase 6 risks).

### D.6 API integration and error handling (L)

**Typed layer.** `ResponseParser<T>` already accepts `Schema.parse`. Stage B adds the following in `shared/api-client`, without codegen:

```ts
export const apiGet = <S extends z.ZodType>(path: ApiPath, schema: S, init?: RequestInit) =>
  apiFetch(path, (b) => schema.parse(b), init);                       // z.output<S>
export const apiSend = <S extends z.ZodType>(method: 'POST' | 'PATCH', path: ApiPath, body: unknown, schema: S, idempotencyKey?: string) => ...
// ApiError gains `code: ErrorCode | null` and `issues`, parsed with contracts' ErrorEnvelope.safeParse.
```

In Stage B the generic would be typed through a contracts type, or `zod` would be added as an Optional direct dependency at the same exact pin. Either way it is one resolved copy.

- **Path params:** typed path builders live next to `queries.ts`, for example `casePath(id: CaseId)`.
- **Errors:**
  - 401 leads to a QueryCache `onError` redirect to `/sign-in?next=…`.
  - 403 shows an inline "not permitted".
  - `validation_failed` issues are shown on form fields.
  - Other errors go to the segment `error.tsx`.
  - A Zod parse failure is reported as a contract mismatch and is not retried.
- **Measured cost:** client-side Zod adds 32.5 KB gzip to a route that does not load it yet. The workspace route already pays it, because the renderer validates surfaces. It is one shared chunk that the browser caches across routes, so **accept it** (F.2).

### D.7 Authentication in the browser (J)

- The sign-in form calls `apiSend('POST', '/auth/sign-in/email', { email, password })`. The server's session hook sets the active organization (ADR 0007).
- Then `queryClient.invalidateQueries(['me'])` and `router.replace(next ?? '/cases')`.
- Sign-out calls `POST /auth/sign-out` and then `queryClient.clear()`.
- Better Auth errors are **not** in `ErrorEnvelope` shape. The auth helper maps status codes to messages (401 is invalid credentials, 429 is "too many attempts") and doesn't parse the library's body.
- There is no boundary change. Importing `better-auth/react` would break `better-auth-only-in-platform-auth` and duplicate what three fetch calls do.
- A Next 16 `proxy.ts` cookie-presence redirect is deferred. It would need the cookie name, which differs with the `__Secure-` prefix over HTTPS, and it adds nothing to security.

### D.8 SSE client (K, Phase 5)

- Web code (`shared/sse`) constructs `new EventSource('/api/v1/sessions/:id/events')`. It is same-origin, so the cookie is sent and `withCredentials` isn't needed.
- It passes an `EventSourceLike` into the renderer's sequencer. ADR 0008 says the renderer "does no networking", while its Consequences section puts "the SSE client" in the renderer. Injection satisfies both: the sequencer lives in the renderer and the socket in the web app.
- Each `data` payload is parsed with the contracts `ServerEvent` schema that Phase 5 adds per PRD 8.4. That is an additive export and outside this audit.

Three requirements that native `EventSource` cannot meet directly, none of which needs a library:

1. **Initial resume.** `EventSource` cannot set `Last-Event-ID` on the first connection. Resuming from the snapshot `seq` therefore needs a query parameter (`?after=<seq>`). The browser sends the header on its own reconnects, and the server must prefer the header when both are present.
2. **Status is not exposed.** On `error` with `readyState === CLOSED`, call `/me` to tell expiry (401) from an outage. The server can answer 204 to stop the browser reconnecting.
3. **Buffering.** Streams must send `Cache-Control: no-cache, no-transform` (Spike D: without it, `next start` gzipped the stream and buffered it until it ended). Keep a Playwright test that runs against `next start`, not only `next dev`.

The helper libraries are rejected:

- `@microsoft/fetch-event-source`: last published 5.6 years ago.
- `eventsource-parser`: only needed for fetch-based streams.

### D.9 Testing strategy (gaps only)

- **Unit and component tests (Vitest, RTL, jsdom):**
  - Add `user-event` to web.
  - Use MSW (`msw/node`, verified against `apiFetch` with a contracts schema) for `queries.ts` and screen tests.
  - SSE is tested with a fake `EventSourceLike`, because jsdom has none.
- **E2E (Playwright, with the fake runner):**
  - Run axe on every new route, not only the gallery.
  - Add a keyboard-only approval test (9.6).
  - Add an SSE drop-and-reconnect test (Phase 5).
- **Coverage:** `pnpm test:coverage` exists but nothing enforces it. Add thresholds in Phase 7.
- **Visual snapshots:** Playwright's built-in `toHaveScreenshot` is deferred until screens settle.

### D.10 Accessibility and performance

- **Accessibility:** Radix primitives, axe in RTL (renderer) and in Playwright, and a manual screen-reader pass in Phase 7. `jsx-a11y` stays out because it has no ESLint 10 support.
- **Performance, using Next built-ins first:**
  - `next analyze` (Turbopack analyzer, available since 16.1).
  - `useReportWebVitals` from `next/web-vitals`.
  - `next/font` if a webfont is added.
  - `next/image` is not needed, because there are no images (9.3).
  - Budgets are set in Phase 7, as PRD 9.6 requires.
- **Rendering:** per-node memo in the renderer is already tested. The React Compiler is deferred. It needs a Babel plugin and slows builds, and the renderer's render-count tests already guard the hot path.

## E. Implementation roadmap

| Stage                                                 | Items                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Immediate** (foundation, no product features)       | I1 query lint plugin; I2 typed API layer and error envelope in `shared/api-client`; I3 ADR 0009 recording these decisions, including the D.2 deviation and the release-age hazard                                                                                                                |
| **Next** (Phase 5–6, with the screens that need them) | `msw` and `user-event` with the first feature `queries.ts`; `shared/sse` and the injected `EventSourceLike` (Phase 5); `shared/ui` Radix wrappers; `error.tsx`, `not-found.tsx` and `loading.tsx`; axe and keyboard e2e per screen; Optional packages only on a screen issue that justifies them |
| **Later** (Phase 7–8)                                 | `@theme` semantic tokens; coverage thresholds; bundle budgets from `next analyze` and Lighthouse; CSP (9.3); revisit Storybook (6.2), `nuqs`, `react-hook-form`, React Compiler, TypeScript 7 once typescript-eslint supports it                                                                 |

## F. Final dependency configuration (proposal only)

### F.1 Proposed manifests

**`apps/web/package.json`.** Scripts are unchanged. `dependencies` are unchanged. The Immediate items add **nothing** here. The full proposed state after the Next items:

```json
{
  "dependencies": {
    "@caselens/catalog": "workspace:*",
    "@caselens/contracts": "workspace:*",
    "@caselens/renderer": "workspace:*",
    "@tanstack/react-query": "5.108.4",
    "next": "16.4.6",
    "radix-ui": "1.8.1",
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@caselens/config": "workspace:*",
    "@tailwindcss/postcss": "4.3.5",
    "@testing-library/dom": "10.4.2",
    "@testing-library/jest-dom": "8.0.0",
    "@testing-library/react": "16.3.3",
    "@testing-library/user-event": "14.6.13",
    "@types/node": "26.6.11",
    "@types/react": "19.3.3",
    "@types/react-dom": "19.3.0",
    "eslint": "10.16.0",
    "jsdom": "31.0.1",
    "msw": "3.0.8",
    "postcss": "8.5.34",
    "tailwindcss": "4.3.5",
    "typescript": "6.0.3",
    "vitest": "5.1.2"
  }
}
```

- **Optional, when justified:**
  - `dependencies`: `lucide-react` 1.84.0 or newer eligible, `@tanstack/react-table` 9.3.1, `recharts` 3.11.3, `server-only` 0.0.1, `zod` 4.6.7 (must equal the contracts pin).
  - `devDependencies`: `@tanstack/react-query-devtools` 5.108.4.
- **`packages/renderer/package.json`:** no change.
- **`packages/config/package.json`:** add `"@tanstack/eslint-plugin-query": "5.108.4"` to `dependencies` (I1).
- **Root:** no change.

### F.2 Measured bundle impact

These numbers come from a throwaway copy built with `next build` (Next 16.4.6, Turbopack).

- **Method.** Next 16 no longer prints sizes, so for each prerendered route I summed the gzip-9 size of every `<script src>` in its HTML. The baseline is a trivial client page: 177.8 KB gzip, which includes React, Next and TanStack Query from `Providers`. `/` is the same.
- **How to read the table.** Each delta counts chunks that the baseline doesn't load, including the page's own tiny chunk.
- **Not covered.** Lazy-loaded chunks are not counted.

| Route imports                                                       | +gzip KB | +raw KB |
| ------------------------------------------------------------------- | -------- | ------- |
| contracts schemas (Zod) for API parsing                             | +32.5    | +113.4  |
| renderer + gallery surface (workspace; includes Zod and Radix Tabs) | +55.0    | +184.5  |
| `radix-ui` Dialog + DropdownMenu + Select + Tooltip + Toast         | +40.2    | +124.6  |
| `lucide-react` (6 icons)                                            | +2.3     | +5.1    |
| `@tanstack/react-table` 9.3.1 (basic)                               | +8.4     | +26.3   |
| `@tanstack/react-virtual` 3.14.31                                   | +11.0    | +38.3   |
| `react-hook-form` 7.92.0                                            | +11.9    | +34.4   |
| `sonner` 2.0.8                                                      | +9.4     | +34.6   |
| `recharts` 3.11.3 (one line chart)                                  | +103.5   | +361.0  |

What the numbers mean:

- `recharts` is the only heavy candidate. If it's adopted, load it with `next/dynamic` on `/usage` only.
- `sonner` would add about 9 KB to duplicate the Radix Toast that is already installed.
- **Compatibility (verified in the copy):**
  - All candidates installed with `pnpm peers check` clean, and `tsc` passed under TS 6.0.3.
  - `next build` passed.
  - MSW 3 intercepted `apiFetch` in Vitest 5 and jsdom.
  - The query ESLint plugin flagged an unstable `QueryClient`, and the existing `providers.tsx` passed.
  - Tailwind 4 interplay is not applicable: Radix is unstyled, and the other candidates ship no Tailwind config.

### F.3 Rejections with reasons (one line each)

- **shadcn/ui:** it generates a parallel component set with its own CSS-variable theme and pulls in CVA, clsx, tailwind-merge and lucide. That competes with the catalog. Copying a Radix wrapper pattern by hand is enough.
- **Base UI (`@base-ui/react` 1.9.0), React Aria, Ark:** each would be a second primitive system next to Radix.
- **CVA, clsx, tailwind-merge:** `cx` and typed variant maps already exist. No component accepts external `className` overrides, so there are no conflicts to merge.
- **CSS Modules:** a second styling approach.
- **`@tailwindcss/typography`:** there is no rich text. Model text is plain React text (9.3).
- **Zustand:** the surface store exists, and no other global client state is needed.
- **Server Actions and route-handler BFF:** out of scope by fixed decision.
- **TanStack Form:** same role as react-hook-form, with no need for either.
- **ECharts:** heavier than Recharts, with no requirement for it.
- **Motion:** CSS transitions, `motion-safe:` and Radix `data-state` attributes are enough.
- **Sonner:** Radix Toast is already installed.
- **Vitest browser mode:** Playwright plus the gallery covers real-browser checks.
- **`eslint-plugin-jsx-a11y` 6.10.2:** peer is `eslint ≤ ^9`.
- **Husky, lint-staged, commitlint:** CI already gates format and lint, and you own git.
- **Changesets:** all packages are private and nothing is published.
- **`@next/bundle-analyzer`:** Webpack only. Use `next analyze` instead.
- **`web-vitals`:** `next/web-vitals` covers it.
- **Better Auth client:** breaks the boundary rule.
- **`fetch-event-source`, `eventsource-parser`:** see D.8.

## Needs testing in Stage B

- The Better Auth 1.7.29 sign-in error bodies and the 429 path, from a real browser.
- The `?after=` initial-resume contract for SSE (it needs an API change in Phase 5).
- `HydrationBoundary` prefetch, if D.2 is ever revisited.
- `next analyze` output in CI.
- Release ages again on the day of install: versions marked "newest eligible" move daily.

Note (2026-12-25): the dev-only gallery this audit mentions was removed because the owner does not use it.
