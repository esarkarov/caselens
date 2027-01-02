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

## Amendment (2026-12-01): Axios as the HTTP transport

**Decision (by the owner):** the web app's HTTP client is Axios 1.21.1. It is pinned exactly and listed in `apps/web` `dependencies` only. This supersedes "with no new dependency" under _Added now_, and any statement in this ADR or in the [frontend stack audit](../frontend-stack-audit.md) that native `fetch` is the client. Neither document evaluated Axios: it is not in this ADR's rejected list, so that list is unchanged.

Only the transport inside `apiFetch` changed. `apiFetch`, `apiGet`, `apiSend`, `ApiError`, `ApiContractError`, `ResponseSchema` and `ApiSendMethod` keep their names and signatures, and `Providers` is unchanged.

**Adapter: `fetch`, set explicitly.** In browsers and in jsdom, Axios's default order (`xhr`, `http`, `fetch`) picks `xhr`, and a test asserts this for jsdom. The fetch adapter keeps the request exactly as it was in Stage B: the same `Request` semantics, `credentials: 'same-origin'`, the caller's `AbortSignal`, and the browser's own `TypeError` on a network failure.

**What the transport does.** It uses one Axios instance, private to the module, with the following settings:

- `responseType: 'text'` with empty `transformRequest` and `transformResponse`, so the existing safe-JSON reader still decides what the body is.
- `validateStatus` accepts every status, so `ApiError` stays the single mapping for non-2xx.
- `Accept: application/json` unless the caller sets it, and the other `RequestInit` options are forwarded as `fetchOptions`.

**What it does not do:**

- No XSRF header from a cookie (`withXSRFToken: false`). CSRF is Phase 7.
- No timeout (`timeout: 0`) and no retries. Axios has none, so TanStack Query's `retry` remains the only retry.
- No interceptors.
- No `User-Agent: axios/…` header.
- No default `application/x-www-form-urlencoded` content type on a body-less `POST`.

**Errors.** No Axios error leaves the module:

- **Cancellation** rejects with `signal.reason`, the `AbortError` that `fetch` rejects with. TanStack Query settles a cancelled query before its `retry` callback could run, so `shouldRetry` is never consulted. A test proves this through `Providers`: one request, `fetchFailureCount` 0, no second call.
- **A network failure** stays what it was: the `TypeError` that `fetch` rejected with. If the runtime reports only a cause, as undici does, the module throws a new `TypeError` that carries that cause. It is not an `ApiError`, and `Providers` retries it once, as before.

**Bundle cost (measured).** The method is the one in audit F.2: a throwaway `next build` with the gzip-9 sizes of the `<script src>` files summed. `Providers` imports `ApiContractError` from the api-client module, so Axios lands in the root layout chunk and costs **+20.6 KB gzip (+56.5 KB raw) on every route**: the baseline route goes from 207.7 to 228.2 KB gzip. The same build shows that the Stage B baseline (207.7 KB) is about 30 KB above the audit's 177.8 KB, because the `Providers → api-client → ErrorEnvelope` import already put Zod in the layout.

**2026-12-01, later: the layout no longer loads the client.** `ApiContractError` and `ApiPath` now live in `shared/api-client/contract-error.ts`, which imports neither Axios nor the contracts. `index.ts` re-exports both, so the public API and the single class are unchanged, and `Providers` imports the small module. The `web-layout-no-api-client` boundary rule fails if anything the root layout imports reaches `axios`, `zod` or `@caselens/contracts`. Measured with the F.2 method in one environment, the baseline route goes from 234.0 to 183.0 KB gzip (the audit commit measures 181.9 KB there; the audit's 177.8 KB came from a different environment). A route that calls `apiGet` stays at about 237.8 KB, so only such a route pays for Axios and Zod.

**Testing.** jsdom has no `fetch` or `Request`, and Node's `Request` rejects relative URLs. The api-client tests therefore import `jsdom-request.ts` first, which resolves relative URLs against `location` the way a browser does. When MSW arrives (see _Deferred_), move that import into `vitest.setup.ts`.

**2026-12-01, later: the relative-request shim lives in the test setup.** It is now installed in `apps/web/vitest.setup.ts`, and `jsdom-request.ts` is gone. This supersedes the testing statement above: tests no longer import the shim themselves, and the move did not wait for MSW.

## Amendment (2026-12-02): Git hooks and commit linting

**Decision (by the owner):** Husky 9.1.7, lint-staged 17.6.3 and commitlint 21.3.0 (`@commitlint/cli` and `@commitlint/config-conventional`) are adopted. This reverses their entry in this ADR's rejected list and in the [frontend stack audit](../frontend-stack-audit.md), whose reason was that CI already gates format and lint. All four are pinned exactly in the root `devDependencies`.

**Scope.** `pre-commit` runs lint-staged and, if the binary is installed, a staged Gitleaks scan. `commit-msg` runs commitlint. Tests, type checks, boundary checks and the build stay in CI, which remains the enforcement: hooks can be bypassed. `prepare` skips hook installation on CI and in production installs (ADR 0002 lists the environment read). Secret scanning has its own workflow. Usage: [development guide](../development.md).

## Amendment (2026-12-02): the stream and the first product screens (Phase 5)

Details are in [ADR 0012](0012-browser-session-stream.md). Relative to the text above:

- **SSE.** The web app owns the `EventSource` (`shared/sse/open-event-source.ts`, the only place that constructs one). Two requirements were incomplete. A `204` is not the only thing that closes an `EventSource`: any non-`200` does, so **the app reconnects itself** with `?after=<lastSeq>`. And the follow-up probe is the **session snapshot, not `/me`**. The client also closes the stream itself when a run settles; the `204` stays as the server's safety net.
- **Sign-in** goes through `shared/api-client` to `/api/v1/auth/*`. The Better Auth browser client stays rejected.
- **From the deferred table:** `shared/sse` exists; every feature `queries.ts` has its query-key factory; `@testing-library/user-event` 14.6.13 (the version already in the lockfile) is a web dev dependency. **`msw` was not added**, by the owner's decision: web tests stub `fetch` and `EventSource` directly. A 401 redirect, a `QueryCache` `onError` and `useMe` were not needed: a signed-out page offers a sign-in link.
- Imperative reads use `queryClient.query`; `fetchQuery` is deprecated in the pinned TanStack Query.

## Amendment (2026-12-03): splitting a feature's queries

A web feature keeps its query keys, options, hooks and mutations in `queries.ts`. When that file serves several resources and is hard to read, it may be split into `<resource>-queries.ts` files beside it, each keeping its own key factory. Other features still import through `index.ts`.

`pnpm check:boundaries` checks that last sentence. No tool checks when a file is split.

## Amendment (2026-12-03): no idempotency header in `apiSend`

Commands carry idempotency keys as contracts body fields ([ADR 0013](0013-actions-and-approvals.md)), so the `idempotencyKey` parameter of `apiSend` and its header are removed when actions are wired.
Until then both exist, and the API ignores the header.

## Status note (2026-12-11): slice S6, the shell and `shared/ui`

Built in slice S6; awaiting the owner's review of the change.

- **Leaves the deferred table:** `shared/ui` (`button.tsx`, whose `asChild` uses the Radix `Slot` of the recorded `radix-ui` 1.8.1, and `request-problem.tsx`, moved from `features/auth`), and `error.tsx` and `not-found.tsx` at the root of `app/`. Both show generic text only. No package was added. `loading.tsx` stays deferred: no segment needs it yet.
- **The `idempotency-key` header is gone.** `apiSend` has no `idempotencyKey` parameter; an action request carries `idempotencyKey` in its body, as the amendment of 2026-12-03 says.
- **Shell.** The `(app)` route group has a layout, a Server Component. The role-dependent part of its navigation is a small client component that reads `/me` with TanStack Query, because the role is server data and Server Components fetch nothing here. It lists only routes that exist and that the role can use: today `Cases` for `tier1`, `tier2` and `manager`, nothing for `admin`. There is still no sign-out control.
- `web-layout-no-api-client` is unchanged and passes: the root layout imports neither the navigation nor `shared/ui`.

## Amendment (2026-12-22): a Next.js proxy for headers and the CSP nonce

**Decision (by the owner, [ADR 0014](0014-phase-7-security-observability.md) D4):** the web app may have one request interceptor, to set response headers and the nonce of the Content-Security-Policy. It is not a route handler, Server Action or backend-for-frontend: it reads no data, makes no authentication decision and sends no redirect. This refines _Data fetching_ above; everything else there stands, and so does the deferral of a cookie-presence redirect in the [frontend stack audit](../frontend-stack-audit.md).

- **File convention.** Next.js 16.4.6, as installed, names the interceptor `proxy`; its build warns that the `middleware` convention is deprecated (read in `next/dist/build/index.js` and `next/dist/lib/constants.js`). The file is `apps/web/src/proxy.ts`, added by slice P7-S4.
- **Rendering.** A page that reads the nonce renders per request. P7-S4 measures the first load before and after its change with the F.2 method.
- **CSRF.** Under _Amendment (2026-12-01): Axios as the HTTP transport_, "No XSRF header from a cookie" holds until slice P7-S3, which makes `shared/api-client` send the CSRF token in an `x-csrf-token` header (ADR 0014 D1).
- **Enforcement.** No rule checks these limits yet. P7-S4 adds a check with the file, in the same change.

## Status note (2026-12-24): the proxy is built (P7-S4)

- **Files.** `apps/web/src/proxy.ts` holds the matcher and wires the policy factory of `src/content-security-policy.ts`, which builds the policy, makes the nonce and returns `NextResponse.next` with the policy on the request (where Next.js reads the nonce) and on the response. It runs for documents only: not for `/api/`, `_next/static`, `_next/image`, `favicon.ico`, `robots.txt` or prefetches. It reads no data and no cookie, decides nothing and redirects nowhere.
- **Check.** `web-proxy-headers-only` in `pnpm check:boundaries` (the two files reach only `next`; fixture row in `tests/repo`) and the ESLint block `caselens/web-proxy` (no `redirect`, `rewrite`, `json`, new response, `fetch` or `cookies`).
- **Rendering.** The root layout awaits `connection()`; every page now renders per request. Measured before and after in the [ADR 0014 status note](0014-phase-7-security-observability.md#status-note-2026-12-24-p7-s4-built-d4).
- **Also added:** `src/instrumentation-client.ts`, a Next.js file that runs in the browser before the app. It sets Zod's `jitless` and the style nonce Radix reads; it fetches nothing. The fixed headers (`nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`) come from `next.config.ts` `headers()`, which the proxy does not need for them.
- **Development.** Only `next.config.ts` reads the phase; it passes `CASELENS_DEVELOPMENT_SERVER` to the proxy through `compiler.defineServer`, so `caselens/env-access` is unchanged.

## Status note (2026-12-24): sign-out, and how a `401` clears the page (UI milestone M0)

This updates the S6 note above ("There is still no sign-out control") and the sign-out line of the [frontend stack audit](../frontend-stack-audit.md). Nothing above changes: no route handler, Server Action, proxy change or new dependency.

- **Sign-out exists.** A "Sign out" button in the `(app)` header (`features/auth/components/sign-out-button.tsx`) posts `POST /api/v1/auth/sign-out` through `shared/api-client`, with the CSRF header. A `2xx` or a `401` counts as signed out. A network error, a `5xx` or a CSRF refusal clears nothing and navigates nowhere, and says so. While the question field or a reply draft on the case view holds text, the button asks first ("Stay" first).
- **One clearing.** `features/auth/session-end.ts` runs once, in this order: close every `EventSource` (`shared/sse` `closeEventSources`), cancel the queries, clear the query and mutation caches, keep them empty against late answers, replace the page content synchronously (`flushSync`), then `location.replace` to `/sign-in?reason=…`. The reason comes from a fixed list and the page prints only its own words for it.
- **Who calls it.** `SessionBoundary` in the `(app)` layout. A confirmed sign-out; a `401` from any query, mutation or the stream's snapshot probe (once, no broadcast); a sign-out in another tab of the browser (BroadcastChannel `caselens-auth`, message `signed-out`, no user data); a page restored from the back-forward cache, which is hidden first and shown again only when `/me` names the same user. Not a `401` of the sign-in mutation, and not the sign-in page or `/`, which are outside the boundary.
- **No retries of a `401`.** `shouldRetry` in `shared/lib/providers.tsx` skips it, so the clearing starts on the first answer.
- **Checks.** Unit and component tests in `features/auth` and the stream test; e2e tests 1 to 8 in `tests/e2e/src/runs.spec.ts`. No lint or boundary rule changed.

## Amendment (2026-12-24): design-system packages and the theme cookie (UI milestone M10)

**Decision (by the owner, through the M10 prompt).** This reverses part of the _Rejected_ list above for three packages and adds a fourth. The other rejections stand.

- **Added to `apps/web` only, at exact versions:** `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.7.3 and `lucide-react` 1.96.0. They were added by name; each was already the latest release and older than 24 hours, so `pnpm-workspace.yaml` is unchanged. The lockfile gains these four packages only.
- **Why:** one variant system for the shared components (Button, Notice) and one class merger that knows the design-token names (`shared/ui/cn.ts`). The shadcn pattern is written by hand; its CLI is never run. Icons are imported one by one, only to tell notices apart, always `aria-hidden` and next to text.
- **Planned later, not added:** Motion, Recharts and React Hook Form, each with its own approval. **Sonner stays out**: answers to commands stay in the `Notice` live region.
- **Theme cookie.** The root layout reads `cl-theme` with `cookies()` from `next/headers`. Only `light` or `dark` is written into the page, as `data-theme` on `<html>`; any other value means "follow the system" and is never echoed. It is a display preference: nothing reads it for authorization, and sign-out keeps it. The browser writes it (`Path=/; SameSite=Lax; Max-Age=31536000`, `Secure` over HTTPS, as the session cookie) and deletes it for System. There is no inline script and no `style` attribute in the server HTML. The proxy still reads no cookie (`caselens/web-proxy` unchanged).
- **Enforcement.** Versions: the manifest and the lockfile, checked by `pnpm install --frozen-lockfile`. The cookie: `apps/web/src/app/layout.test.tsx` (bad values never in the HTML, no script, no style attribute) and `tests/e2e/src/appearance.spec.ts` (first frame without JavaScript, live change, sign-out keeps it). Nothing lints which packages may import CVA or `tailwind-merge`; by convention only `shared/ui` does.

## Status note (2026-12-25): the application shell, the sidebar cookie and page titles (UI milestone M11)

**Decision (by the owner, through the M11 prompt):** the shell below and the `cl-sidebar` cookie. No package, contract, catalog, renderer, API, CI or page-policy change; `links.ts` and who sees what are unchanged. This updates the M0 note above (the sign-out button) and the theme control of the M10 amendment (the header radio group).

- **Shell.** `features/navigation/components/app-shell.tsx`, inside `SessionBoundary` in the `(app)` layout. From 1024 px a sticky sidebar beside the page: 216 px expanded by default from 1360 px, a 60 px rail by default from 1024 px. Below 1024 px a top bar ("Open navigation" and the page's name, or the case reference) and a Radix Dialog drawer named "Navigation". The page scrolls as a document. The sign-in page has no sidebar.
- **`cl-sidebar`.** The `(app)` layout reads it with `cookies()`; only `expanded` or `rail` reaches the page, as `data-sidebar` on the shell, and any other value means no choice and is never echoed. CSS (a `rail` custom variant in `globals.css`) chooses the default by width, so the server never needs the width and the first painted frame has the final size. The browser writes it with the attributes of `cl-theme` (`shared/lib/preference-cookie.ts`). It is a display preference: nothing reads it for authorization, and sign-out keeps it. Below 1024 px it is ignored.
- **Account menu.** `features/auth/components/account-menu.tsx`, a Radix DropdownMenu opened from "Account: <role>" (`/me` names no person): Theme (System, Light, Dark) and Sign out. It replaces the header's theme radio group and sign-out button. Sign-out keeps every M0 rule; its waiting state and failures show in a fixed region outside the menu (`sign-out.tsx`).
- **Waiting count.** Beside Approvals, from the approvals query's key and fetcher without polling; the person's own requests left out; nothing at zero, while loading or after an error; "N+" for a first page. Yellow is allowed in three files only (`tests/repo/src/marker-colour.test.ts`).
- **Titles.** `metadata` per route under the root template "%s · CaseLens" (`shared/lib/document-title.ts`). A case page is "Case · CaseLens" from the server and "HG-1001 · CaseLens" once loaded; its log "Log and replay: HG-1001 · CaseLens". The reference only, never the subject, because a title stays in the history. An ended session sets "CaseLens" as it hides the page.
- **Skip link and frames.** "Skip to content" first in the body of every page, to `<main id="content" tabIndex={-1}>`; one `main` and one `h1` per page; signed-in pages start at the left beside the sidebar with 40 px padding (18 px below 1024 px) and keep their maximum widths (`shared/ui/page-frame.ts`).
- **Policy.** Tooltip, DropdownMenu and Dialog render their content only when open, on the client; positions are set through the CSSOM and the scroll lock's `<style>` takes the nonce from `instrumentation-client.ts`. The e2e policy watch saw no violation with the menu, a tooltip and the drawer open in both themes.
- **Enforcement.** `app/(app)/layout.test.tsx` (bad cookie values never in the HTML, no script, no style attribute); `features/navigation` unit tests; `tests/e2e/src/shell.spec.ts` (first frame without JavaScript at 1440, 1280 and 1024 px with each choice, the rail by keyboard, the drawer, sign-out from each place, titles, the skip link, axe in both themes) and `appearance.spec.ts` (720 px reflow, forced colours).

## Status note (2026-12-25): the workspace panes, and limits as money (UI milestone M12a)

**Decision (by the owner, through the M12a prompt):** the case page becomes three panes, and the web shows refund limits as money. No package, cookie, contract, catalog, renderer, API, prompt, CI or page-policy change. The owner accepts or rejects the pilot after M12b.

- **Panes.** Case view, Record and Activity, by the width of the workspace itself (a container query, so the sidebar's state counts): from 1200 px all three (240 px, the case view, 300 px), from 780 px the case view and one 300 px pane with the tabs Record and Activity, below that one column with three tabs. This replaces the single column of run controls, activity, case view and actions.
- **Order in the DOM:** header, case view, record, activity, whatever the eye sees first. The tab buttons stand before the panes.
- **One instance of each pane, never unmounted.** CSS alone hides a pane, so a typed question, an edited draft, open disclosures and the event stream survive a tab, a resize and the sidebar. No tab library: the ones considered unmount hidden content by default, and the roles have to follow the width.
- **What must always be seen** is in the header, not in a pane: reference and subject, type and status, the run word, the result of an action, trouble with the updates.
- **Limits as money (B42), replacing D11a.** [ADR 0014](0014-phase-7-security-observability.md) kept limits in minor units without a currency (item a, "Policy currency"). In the record pane they are now amounts, "50.00 USD" when the server has compared a refund's currency with the order's, otherwise "50.00" and "In the currency of the order." `shared/lib/money.ts` takes the number of decimals from `CURRENCY_MINOR_DIGITS`. A policy still stores no currency. `/policies` still shows minor units until M15: the two screens differ until then, on purpose.
- **Enforcement.** `workspace-panes.test.tsx`, `record-and-activity.test.tsx` and `tests/e2e/src/workspace.spec.ts` (every layout in the first painted frame and after loading, typed text through all layouts with one stream, a result on a phone, tabs by keyboard, axe and the page policy in both themes).

## Status note (2026-12-25): a `401` while a sign-out waits for its answer (B92)

This changes one case of "Who calls it" in the M0 status note above ("a `401` from any query, mutation or the stream's snapshot probe (once, no broadcast)"). Approved by the owner. The rest of that note stands.

- **Rule.** While a sign-out waits for its answer, a `401` from any request, the `/me` check of a restored page included, counts as its confirmation: tell the other tabs, clear, and load `/sign-in?reason=signed-out`, once. Nothing waits for the late answer, and it adds nothing.
- **Why.** The `401` cleared the page without the broadcast, and the page could be gone before the sign-out's own answer sent it, so the other tabs kept their case data.
- **Unchanged.** A sign-out that fails without a `401` clears nothing and says so. A `401` without a waiting sign-out, or after a failed one, says that the session ended and is not broadcast.
- **Where.** `SessionBoundary` now sends the broadcast, not `SignOutProvider`. Tests: `session-boundary.test.tsx` and the two-tab test in `tests/e2e/src/runs.spec.ts`.

## Status note (2026-12-25): the reading line and the confirmation before Approve (UI milestone M12b)

**Decision (by the owner, through the M12b prompt).** No package, cookie, contract, catalog, renderer export, API, prompt, CI or page-policy change. The renderer's part is in the [ADR 0008 status note](0008-generative-ui-runtime.md) of this date, the stream's in [ADR 0012](0012-browser-session-stream.md).

- **Reading line,** in the case header, only while the view holds a decision that is still open: "Read first: 1 warning. Then decide: …", or "Decide: …" without a warning. Each item is a link that moves the view and the focus to its passage; on a phone it opens the Case tab first. The name of a decision is the server's summary of the offer; requested and answered offers leave the line. Warnings are counted from the component type and tone, never from words. The links use the marker colours, so `passage-link.tsx` joins the files allowed to (`tests/repo/src/marker-colour.test.ts`, now four).
- **Confirmation before Approve.** Approve in a card opens a dialog titled with the server's effect and a question mark, with "The server checks your limit. Within it, the action runs at once.", the agent's reason and the warning link. Cancel is first and focused, sends nothing and leaves the card as it was, a typed draft included. What was confirmed is sent only if the view still has the same revision and the same offer; otherwise nothing is sent and the notice says that the card changed. The confirmation is a safeguard against a slip, not a permission: the server decides again. Reject keeps its reason dialog. Sending a reply for approval has no extra dialog, because another decision follows.
- **Results name the action** with the server's summary: "Done: Refund 6.00 USD on order ORD-8F3A21." and the same form for every other answer.
- **Dialogs** stand above the sticky phone tabs, and one taller than the window scrolls.
- **Enforcement.** `features/workspace/components/decisions.test.tsx`, `actions-panel.test.tsx`, and `tests/e2e/src/decisions.workspace.spec.ts` (1440 and 390 px, keyboard, both themes, axe and the page policy).

## Status note (2026-12-26): the pilot is accepted, and four corrections (UI milestone M12c)

**The owner accepted the design pilot (M12) on 2026-12-25.** The corrections below come from the owner's review, through the M12c prompt. No package, cookie, contract, catalog, renderer export, API, prompt, CI or page-policy change. The renderer's part is in the [ADR 0008 status note](0008-generative-ui-runtime.md) of this date.

- **No new mount after an answer.** This replaces the rule of slice S6 (the "remount" in [ADR 0013](0013-actions-and-approvals.md)) that the case view is mounted again after every answer. Its purpose stays: the cards forget what they said about their own request and ask for the effect again, so no card claims a success the server did not give.
- **A question that would replace a draft asks first:** "Start a new run?", "Your changes to the reply may be replaced.", with "Stay" first and focused, then "Start run". Without unsent changes there is no dialog.
- **Header.** The status stands beside the title when both fit on one line, and under it otherwise, at every width.
- **"Server check"** lists the proposals in the order of the view. The view gives the order only; every word is still the server's.
- **Replay.** One sentence above the view, tied to its group: "This is a replay. Nothing can be sent from here."
- **Forced colours.** On the sidebar and the top bar the two ink tokens are `CanvasText`, so the reported colour is the painted one.
- **The token rule of the renderer** is repeated in `shared/ui/unbroken.tsx` for the reading line, the record pane and every dialog, because the renderer does not export it; a test holds the two together.
- **Enforcement.** `features/workspace/components/decisions.test.tsx`, `features/workspace/passages.test.tsx`, `features/audit/components/case-log.test.tsx` and `tests/e2e/src/decisions.workspace.spec.ts`.

## Status note (2026-12-27): the replay's banner, and no Recharts (UI milestone M16)

- **Replay.** The banner "Read-only replay. You see the case view as it was. Nothing here can be sent." takes the place of the sentence in the M12c note, and describes the replayed group as that did.
- **Recharts** is no longer planned: the usage page draws its own SVG ([ADR 0014](0014-phase-7-security-observability.md)).

## Amendment (2026-12-28): where query code stands

[ADR 0016](0016-web-responsibility-folders.md) supersedes the amendment of 2026-12-03 "splitting a feature's queries": keys, options, hooks and mutations no longer share `queries.ts` or `<resource>-queries.ts` files at the feature root. Request functions, query keys and `queryOptions` go in `api/`, query and mutation hooks in `hooks/`.

One key factory for each resource, imports from other features through `index.ts`, the stack, data fetching in the browser and the ban on Server Actions and route handlers stay. The code still has the old files until an approved batch moves them.

## Status note (2026-12-29): a `401` before anyone was signed in

This changes one case of the notes of 2026-12-24 (M0) and 2026-12-25 (B92): "a `401` without a waiting sign-out … says that the session ended". Decided by the owner. The rest of those notes stands.

- **Rule.** A `401` says that the session ended only when the loaded page had a confirmed signed-in person: a successful answer to one of its requests. Without one, the plain `/sign-in` opens with no `reason` and no message. Before, a new visitor read "You are signed out.".
- **Unchanged.** The clearing runs in full in every case. So do sign-out, a session that ends during work, a changed user and a sign-out in another tab.
- **Limit.** A reload, a new tab, or Back after a sign-out loads a new page, which has no confirmed person, so it opens the plain page too. Telling them apart would need something stored in the browser.
- **Where.** `SessionBoundary`, reason `not_signed_in`. Tests: `session-boundary.test.tsx` and `tests/e2e/src/smoke.spec.ts`.

## Amendment (2026-12-30): React Hook Form and a direct Zod in the web app

Decided by the owner. This supersedes two rows of _Deferred and optional_: `react-hook-form`, and `zod` as a direct web dependency.

- **Where.** The usage range, the audit filters and sign-in. Every rule of a form stands once, in a schema in the feature's `schemas/`. Other forms stay as they are.
- **Packages.** `react-hook-form` 7.94.0 and `zod` 4.6.7 in `apps/web`, exact; one copy of Zod for all packages. The resolver is our own (`shared/utils/schema-resolver.ts`), so `@hookform/resolvers` is not a dependency.
- **Cost.** 12.9 to 13.1 KB gzip on the first load of each of the three pages (`/sign-in` 257.4 to 270.3, `/usage` 316.0 to 329.0, `/audit` 320.0 to 333.1, polyfills included). `/cases` grows by 0.4 KB and `/` by nothing. Zod was already loaded there through contracts.
- **Sign-in.** The fields are uncontrolled, so what the browser filled in before React was ready stays and is sent; the old form emptied it. They have no `name`, so a form sent before that moment puts nothing in the address. One submit sends one request, also after two at once, and the next try is possible after every result.
- **Audit filters.** A date above the year 9999 is refused with a visible reason. Before, Apply failed without one.
- **Enforcement.** The import rules in [ADR 0003](0003-boundary-enforcement.md), the tests beside the three forms, `tests/e2e/src/pages.shell.spec.ts` and `records.shell.spec.ts`.

## Amendment (2026-12-30): Storybook (UI milestone M17a)

Decided by the owner. This supersedes one entry of _Deferred and optional_: Storybook.

- **Why.** Some components and states have no screen in the app, so no browser check reached them since the development gallery was removed (backlog B83 and B84).
- **Packages.** `storybook`, `@storybook/nextjs-vite` and `@storybook/addon-a11y` 11.1.0, and `vite` 8.4.0 (the version of Vitest), exact, for development only, in `apps/web`. No other add-on and no hosted service.
- **What it shows.** The real components with the app's style sheet, fonts and theme attribute. Stories hold invented data and never call the API. Where they stand: the [standard](../architecture/frontend/folder-and-coding-standard.md#stories).
- **No outside request.** The server listens on `127.0.0.1` only. Telemetry and the update check are off. `disableWhatsNewNotifications` only hides the news and the server still asked storybook.js.org for it, so `.storybook/main.ts` answers that event itself, through Storybook's `experimental_serverChannel`. Check this again with every Storybook upgrade.
- **The product.** No story is in the Next.js build, and the files of every route are the same, byte for byte. The page policy is unchanged.
- **Check.** `pnpm test:stories` builds Storybook and opens every story in both themes, in the browser job of the CI. There is no comparison of pictures.

## Status note (2026-12-31): where the end of a session stands

No rule about a `401`, a sign-out or a restored page changes. The status notes of 2026-12-24, 2026-12-25 and 2026-12-29 name `SessionBoundary` as the place. Now `features/auth/api/create-session-control.ts` holds the rules, `hooks/use-session-lifetime.ts` watches the caches and the other tabs, and `hooks/use-restored-page.ts` checks a restored page. `SessionBoundary` starts them and draws the result.

## Status note (2027-01-01): sign-out always asks

Decided by the owner. This replaces one sentence of the status note of 2026-12-24: "While the question field or a reply draft on the case view holds text, the button asks first". Now every sign-out asks, with "Stay" first and focused, then "Sign out". With unsent text the dialog also says that this text will be lost.

The dialog stays open until the answer comes: "Signing out…" is on its button, and "Stay", Escape and a click outside do nothing meanwhile. A problem is shown in the dialog, with "Try again" and "Stay". This replaces the status and the alert in a fixed region of the note of 2026-12-25. After a `5xx`, a lost connection or an unreadable answer the words are "Result not known", because the server may have ended the session; only a `4xx` says "Not signed out". Requests have no time limit, so one that hangs keeps the dialog open until the page is reloaded.

The rest of these notes stays: one request, nothing cleared until the server confirms, one clearing, and the other tabs.

## Status note (2027-01-01): a sign-out without an answer

Decided by the owner. This replaces the sentence of the note above that a request that hangs keeps the dialog open until the page is reloaded. After 10 seconds without an answer the dialog says "This is taking longer than usual.", and "Stay", Escape and a click outside work again. The request has no time limit and runs on, and no second one is sent meanwhile. A late confirmation signs out as always. A late failure after "Stay" says nothing, and the person can sign out again.

## Amendment (2027-01-01): a reply is confirmed, and every run that can replace it asks (U4)

Decided by the owner (backlog B143 and B144). The rules of the server do not change: a reply, a note and an escalation run at once, and only a refund can wait for approval.

- **A reply asks first.** "Send reply…" opens the dialog that Approve has: "Send this reply to the customer?", what happens, the complete text, "Cancel" first and focused, then "Send reply". Nothing is sent before that. The revision, the offer and the idempotency key are checked and kept as for Approve.
- **The sentence says what this version does:** "It runs as soon as you confirm, and you cannot take it back. In this version sending is simulated: no message reaches the customer." "It is sent as soon as you confirm" would not be true while the executor is a mock. Real sending must change this sentence in the same change.
- **The Approve dialog says the whole rule.** For a refund it replaces the sentence quoted above with "The server checks your limit. Within it, the refund runs at once. Above it, nothing runs before a person with a higher limit approves it." For an escalation: "No limit applies: it runs as soon as you approve."
- **"Start a new run?"** now stands before every command that starts a run while a reply has unsent changes: "Investigate", "Retry run", the commands of a card, "Reject this request" and "Retry the request" when it starts a run. A revision that sends exactly the changed text does not ask about that text. "Stay" sends nothing and keeps everything; a retry keeps its id.
- **Enforcement.** `decisions.test.tsx`, `actions-panel.test.tsx` and `passages.test.tsx` in `apps/web/src/features/workspace`; the journeys in `tests/e2e`.

## Amendment (2027-01-02): notes and forms are protected, and a decision on its way is not asked for

Decided by the owner (backlog B147, B151, B152).

- **"Start a new run?"** also stands before a run that can replace a changed note or form, and its sentence names only what has changes, in the plural for two of a kind. This replaces "while a reply has unsent changes" in the amendment above. A form does not ask about the answers it sends, nor about answers that the server has accepted. Filters do not count.
- **Sign-out** says that unsent text will be lost whenever the view has a draft or a form, changed or not.
- **The reading line** leaves out an action, a note or a rejection that is on its way, until the server's list of actions was read again. After a refusal or an unknown result it shows what that list says.
- **A rejection whose dialog was closed early** has the same line as Approve: "In progress: rejecting the proposal “…”. The result is not known yet." It takes the focus, which went back to the opener before.
- **Enforcement.** `decisions.test.tsx`, `rejected-proposal.test.tsx`, `passages.test.tsx` and `investigation.test.tsx` in `apps/web/src/features/workspace`.

## Amendment (2027-01-02): query keys and options stand in `hooks/`

By the owner, with [ADR 0016](0016-web-responsibility-folders.md#amendment-2027-01-02-the-structure-of-approvals-is-the-standard). This replaces "Request functions, query keys and `queryOptions` go in `api/`" in the amendment of 2026-12-28: `api/` keeps the requests, and keys, `queryOptions` and the hook stand in one file in `hooks/`. It holds for the folders that have the new layers, today `features/approvals`; the others follow at their turn. The stack and data fetching in the browser stay.

## Amendment (2027-01-02): `shared/api` and `httpClient`

By the owner. The typed API layer moves from `apps/web/src/shared/api-client` to `apps/web/src/shared/api`; older sections keep the old path.

- **One object.** `httpClient.get`, `post` and `patch` replace `apiGet` and `apiSend`. `apiFetch` is removed: only tests used it. The requests are the same: address, method, headers, body, credentials, number and order.
- **Errors.** The small files that each read one thing of an error are one file, `error-checks.ts`, with `classifyApiError` for every kind. It imports nothing, so the root layout still loads neither Axios nor Zod.
- **New: a redirect is an error** (`redirect: 'error'`). The API sends none. Before, the browser followed one and the app accepted the answer of the other address, within the limits of the page policy.
- **Enforcement.** New rules `web-axios-only-in-shared-api`, `web-shared-api-public-entry` and `web-error-checks-alone`. `web-layout-no-api-client` is now called `web-layout-no-axios-or-zod` and checks the same. The lint limit on request functions names `httpClient`.
