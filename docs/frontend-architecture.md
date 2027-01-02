# Frontend architecture (`apps/web`)

How code is imported, rendered and tested in the web app, and how its screens behave. **Folders, responsibilities and file names are in the [web architecture](architecture/frontend/README.md)** and its [standard](architecture/frontend/folder-and-coding-standard.md) ([ADR 0016](adr/0016-web-responsibility-folders.md)); this guide does not repeat them. The stack is in [ADR 0009](adr/0009-frontend-stack.md), package boundaries in [ADR 0002](adr/0002-package-boundaries.md). Where a rule is enforced by a tool, the section [What enforces what](#what-enforces-what) names it.

## Layout of `src/`

Imports flow one way: **`app` → `features` → `entities` → `shared`**. Nothing imports a level above it.

**`features/approvals` is the reference for the layers;** the other folders follow one by one ([roadmap](architecture/frontend/refactoring-roadmap.md#5-what-comes-next)). A file moves only with the owner's approval, together with its rules and tests ([rules for a move](architecture/frontend/refactoring-roadmap.md#3-rules-for-a-later-move)).

**Authority.** The server alone decides permissions, limits, money and execution. A web rule is for display and workflow.

## Naming

| Topic     | Rule                                                                                                                                                                                                                                                                                |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Files     | See the [standard](architecture/frontend/folder-and-coding-standard.md#8-naming).                                                                                                                                                                                                   |
| Types     | Contract shapes are always the contracts' inferred types (PascalCase, same name as the schema). `interface` or `type`: see the [standard](architecture/frontend/folder-and-coding-standard.md#9-typescript-and-contracts). String-literal unions, never `enum`. No `xSchema` names. |
| Queries   | One query-key factory for each resource.                                                                                                                                                                                                                                            |
| Constants | Add a constant only when it is reused or meaningful. Never copy a constant from contracts or catalog; derive its type instead (`features/audit/testing/fake-case.ts` types its version as `typeof CATALOG_VERSION`).                                                                |

**Forms.** The usage range, the audit filters and sign-in use React Hook Form with a Zod schema in `schemas/` ([standard](architecture/frontend/folder-and-coding-standard.md#schemas), ADR 0009 amendment of 2026-12-30). The fields are uncontrolled, and a form is checked on submit only. The sign-in fields have no `name`, so that a form sent before React is ready puts nothing in the address.

## Imports

**`@/` maps to `apps/web/src/`.** It is declared once, as `paths` in `apps/web/tsconfig.json` (`"@/*": ["./src/*"]`, without `baseUrl`, which TypeScript 6 deprecates). Next.js, `tsc`, Vitest (`resolve.tsconfigPaths`) and dependency-cruiser (`options.tsConfig`) all read that entry, so there is no plugin and no second copy.

| Import                                                                                                       | Form                                                  |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Leaves the current slice or shared folder: app → features, features → shared, shared → another shared folder | `@/`, e.g. `@/features/cases`, `@/shared/utils/money` |
| Same folder, or one level up inside the same feature or shared folder                                        | relative: `./case-row`, `../hooks/use-case-filters`   |
| Two or more levels up                                                                                        | never (`../../` is a lint error)                      |
| Another workspace package                                                                                    | by name: `@caselens/contracts`                        |

- **A feature is imported only through its `index.ts`** (`@/features/cases`), from other features and from `app` alike. An import from one feature to another has to be on the list `FEATURE_EDGES`, which only shrinks.
- **An entity is imported through its `index.ts` or its `rules.ts`.**
- **No other barrels.** Files in the root-layout chain import the specific file. `app/providers.tsx` and pure code import `@/shared/api/error-checks`, not `@/shared/api`, so that Axios and Zod stay out of the layout that ships on every route (ADR 0009 amendment).
- **Order of import groups:** node and external packages, then `@caselens/*`, then `@/`, then relative, then CSS. This is a written convention only, with no sorting tool.
- No import in `src/` uses `../../`. The font paths in `src/app/fonts.ts` are file paths for `next/font/local`, not imports.

## Client and server components

- Pages and layouts are Server Components that render client feature components.
- `'use client'` goes on the smallest component that needs state, effects, browser APIs or client hooks, such as `Providers`, the sign-in form, the case list and the case workspace.
- Server data is fetched in the browser with TanStack Query through `shared/api`; Server Components render layouts, navigation and static chrome only (ADR 0009).
- Live run state is not query data: it comes from the event stream through the renderer's sequencer and surface store. A settled run refreshes the snapshot query, which holds the messages ([ADR 0012](adr/0012-browser-session-stream.md)).
- Only `shared/sse` constructs an `EventSource`.
- **No route handlers and no `app/api/`.** `/api/*` is rewritten to the Fastify API (ADR 0006, ADR 0009).

## Performance

- No blanket `memo`, `useMemo` or `useCallback`. Use them where identity matters, as `replayed-view.tsx` does for the renderer `host`.
- `next/dynamic` only for measured heavy or route-specific code.
- The root layout's size is measured with the method in [audit F.2](frontend-stack-audit.md#f2-measured-bundle-impact). On 2026-12-29 the baseline route `/` loads 199.4 KB of JavaScript (gzip, 1 KB = 1,024 bytes): 11 files of a production build with Next.js 16.5.3, of which 38.6 KB is the `nomodule` polyfill that current browsers skip. Older figures come from other environments and versions, so compare only builds of one machine.

## Tests

- Behaviour-oriented tests with Testing Library, colocated with the code. Shared setup lives in `apps/web/vitest.setup.ts`.
- `user-event` is available; MSW is not used. Tests stub `fetch`, and `EventSource` with `features/workspace/testing/fake-event-source.ts`.
- End-to-end tests stay in `tests/e2e`. The run tests drive a production build (`next start`); the smoke tests use `next dev`.

## What enforces what

| Rule                                                                                                                | Enforced by                                                                            |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| A feature uses another feature only through its `index.ts`                                                          | `web-feature-isolation` (`pnpm check:boundaries`)                                      |
| Code outside `features/` reaches a feature only through its `index.ts`                                              | `web-feature-public-entry`                                                             |
| `shared` never imports `app`, `features` or `entities`                                                              | `web-shared-no-app-or-features`                                                        |
| A feature imports only the features on its list; a feature without a list imports none                              | `web-feature-edges:<name>`, `web-feature-edges`                                        |
| An entity imports no `app`, feature or other entity                                                                 | `web-entities-direction`, `web-entity-isolation`                                       |
| An entity is reached only through `index.ts` or `rules.ts`                                                          | `web-entity-public-entry`                                                              |
| An entity's `rules.ts` reaches no UI, query or transport code, no hook, component or `testing/`                     | `web-entity-rules-pure`                                                                |
| `utils/`, `models/` and `constants/` reach no UI, query or transport code, no hook and no `testing/`                | `web-pure-folders`, `web-shared-pure-folders`; for `surface-at.ts` `web-surface-at-*`  |
| `models/` and `constants/` import only contract types and each other, as the standard says                          | `web-models-imports`, `web-constants-imports`                                          |
| `utils/`, `models/` and `constants/` of a feature use only an entity's `rules.ts`                                   | `web-pure-use-entity-rules`                                                            |
| `schemas/` imports only Zod, contracts and pure code of its slice                                                   | `web-schemas-imports`                                                                  |
| `utils/` and `api/` take only types from `schemas/`; only `schemas/` imports Zod                                    | `web-schemas-types-only`, `web-zod-only-in-schemas`                                    |
| Only `ui/` and `hooks/` use React Hook Form; `schema-resolver.ts` takes its types                                   | `web-form-library`, `web-schema-resolver-types`, `web-no-form-devtools`                |
| `api/` imports no React, Next.js, Radix UI, hook or component, and only types of the renderer                       | `web-api-no-ui`, `web-api-renderer-types`                                              |
| `send-command`, `session-stream`, `run-events` and `surface-origin` get their transport passed in                   | `web-api-transport-passed-in`                                                          |
| In a layered folder, only `repositories/` imports `api/`, and only `repositories/` and `testing/` import `mappers/` | `web-layered-api-importers`, `web-layered-mapper-importers`                            |
| In a layered folder, only `hooks/` imports `repositories/` and TanStack Query                                       | `web-layered-repository-importers`, `web-layered-query-in-hooks`                       |
| `mappers/` and `repositories/` reach no React, UI, hook, stream or Axios                                            | `web-layered-no-ui`                                                                    |
| In a layered folder, only the data layer and `testing/` name the server's shapes                                    | ESLint block `caselens/web-layered-features`                                           |
| Only a layered folder has `mappers/` and `repositories/`                                                            | `tests/repo/src/web-conventions.test.ts`                                               |
| `services/` reaches no React, UI, hook, component or stream                                                         | `web-services-no-ui`                                                                   |
| Only `create-*.ts` in `services/` connects a service to requests                                                    | `web-services-transport-passed-in`                                                     |
| `ui/` and `api/` never import `services/`                                                                           | `web-components-no-services`                                                           |
| `hooks/` never imports `ui/` or `shared/ui`                                                                         | `web-hooks-no-components`                                                              |
| `ui/` imports only query options and error readers from `api/`, and never `shared/sse`                              | `web-components-api`                                                                   |
| No feature or entity has a folder `components/`; its components are in `ui/`                                        | `web-no-components-folder`, `tests/repo/src/web-conventions.test.ts`                   |
| Production code never imports `testing/`                                                                            | `web-no-testing-in-production`                                                         |
| Production code never imports a story, `.storybook/` or a Storybook package                                         | `web-no-stories-in-production`                                                         |
| A story of a feature imports no other feature                                                                       | `web-story-own-feature`                                                                |
| Every shared and every catalog component has a story, and a story stands beside its component                       | `tests/repo/src/stories.test.ts`                                                       |
| Every story passes axe, the font scan and 320 px in both themes, with no error and no outside call                  | `pnpm test:stories` (`tests/e2e/stories/stories.spec.ts`)                              |
| `api/` uses no hook of TanStack Query                                                                               | ESLint block `caselens/web-api-folder`                                                 |
| `hooks/`, `ui/`, `services/`, `mappers/` and `repositories/` don't use `httpClient`                                 | ESLint block `caselens/web-hooks-and-components`                                       |
| Only `shared/api` imports Axios, and others reach it through `index.ts` or `error-checks.ts`                        | `web-axios-only-in-shared-api`, `web-shared-api-public-entry`                          |
| `shared/api/error-checks.ts` imports nothing                                                                        | `web-error-checks-alone`                                                               |
| No Server Component takes a constant from a file with `'use client'`                                                | `tests/repo/src/client-constants.test.ts`                                              |
| Every feature and entity, a new one too, holds only approved files and folders at its root                          | `tests/repo/src/web-conventions.test.ts`                                               |
| A path in a mock or a dynamic import leads to a file                                                                | `tests/repo/src/web-mock-paths.test.ts`                                                |
| A feature never imports `app`                                                                                       | `web-features-no-app`                                                                  |
| No `route.*` anywhere in `app/`, nothing under `app/api/` (including files with no imports)                         | `web-no-route-handlers` and its `orphan` twin                                          |
| The root layout never reaches Axios, Zod or `@caselens/contracts`                                                   | `web-layout-no-axios-or-zod`                                                           |
| The proxy (`src/proxy.ts`, `src/content-security-policy.ts`) reaches only `next`                                    | `web-proxy-headers-only`                                                               |
| The proxy makes no redirect, rewrite, body, `fetch` or cookie read                                                  | ESLint block `caselens/web-proxy` (`pnpm lint`)                                        |
| Every document has the policy and no page breaks it                                                                 | `tests/e2e`: `policy.spec.ts` and the watch in `policy-watch.ts` on every test         |
| `@/` imports always resolve                                                                                         | `no-unresolvable`; the checker fails if `apps/web/tsconfig.json` is missing or invalid |
| No `../../` imports in `apps/web/src`                                                                               | ESLint core `no-restricted-imports`, block `caselens/web-imports` (`pnpm lint`)        |
| kebab-case names; at most 4 folders, route groups not counted                                                       | `tests/repo/src/web-conventions.test.ts` (`pnpm test`)                                 |
| A fake case's catalog version matches the catalog                                                                   | `tsc` (`typeof CATALOG_VERSION`)                                                       |

"Reaches" includes indirect and type-only imports. A layered folder is one in `packages/config/eslint/web-layered-slices.json`, today `features/approvals`. Why each rule exists: [ADR 0003](adr/0003-boundary-enforcement.md) and its amendments.

The dependency-cruiser rules are tested against a generated fixture in `tests/repo/src/boundaries.test.ts`, where every web violation is written with `@/`. Because dependency-cruiser resolves `@/*` for every cruised file, a package that borrowed the alias would land in `apps/web` and fail its workspace-graph rule; the fixture covers that case too.

Not enforced by a tool: what `config/` imports (no such folder exists yet), that a component of a waiting folder calls no request function which stands in the same file as its query options (`changeMemberRole`), one component per file, the shape of props, the absence of comments, `retry`, `networkMode` and `gcTime` of a mutation, the order of import groups, the `'use client'` placement, and the naming of types and constants.

## Session, times and wide tables (added 2026-12-24, UI milestone M0)

- **The session boundary.** `features/auth`'s `SessionBoundary` wraps the `(app)` layout. Every way a session ends (sign-out here, sign-out in another tab, a `401` from a query, a mutation or the stream, a back-forward cache restore for an ended session) runs one clearing, `api/session-end.ts`, and then loads `/sign-in?reason=…`, or the plain `/sign-in` when a `401` comes before anyone was confirmed on the loaded page. The rules are in `api/create-session-control.ts`; `hooks/use-session-lifetime.ts` and `hooks/use-restored-page.ts` watch for the end, and the component draws it. A component that holds unsent text calls `useUnsentWarning(true)` (from `@/features/auth`) so sign-out asks first; today the question field and a reply draft on the case view do. Nothing about the person or typed text is stored in the browser ([ADR 0009 status note](adr/0009-frontend-stack.md#status-note-2026-12-24-sign-out-and-how-a-401-clears-the-page-ui-milestone-m0)).
- **One time format.** `shared/utils/utc-time.ts`: `formatUtcDateTime` ("23 Dec 2026, 22:56 UTC", 24-hour) and `formatUtcDate` ("23 Dec 2026"). Product screens use nothing else; a `datetime-local` filter is read as UTC and says so. The renderer formats on its own (`packages/renderer/src/format.ts`, en-US, UTC, no zone name) and is not changed here.
- **Server unavailable.** `getUnavailability` of `shared/api` tells a `503` in the API's own error body (`reported`) from a `502`, `503` or `504` without it (`unconfirmed`). A screen says "Nothing was started" or "Nothing was sent" only where the route proves that a `503` comes before any write (run starts and interactions, `apps/api/src/features/runs/service.ts`; see the [backlog](architecture/phase7-8-backlog.md#closed-in-m0-2026-12-24)); everywhere else it says the result is not known (`shared/constants/result-not-known.ts`).
- **Wide tables.** `shared/ui/scroll-region.tsx` scrolls a table sideways inside a labelled region with a tab stop, never the page. It is `relative`, so a visually hidden label in a cell cannot widen the page.

## Error reasons, a `500` and audit seconds (added 2026-12-24, UI milestone M9)

- **Error reasons.** `ApiError.reason` holds a reason the contract names (`ErrorReason`: `prices_not_set` and `other_runs_active`), or `null`. A screen uses it only to choose words, and only in the branch where the route already proves nothing was stored. `other_runs_active`, a `429`, reads "Not started: other agent runs are still working, …" and shows no time. `prices_not_set`: run start and retry ("Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.") and an agent card ("Not sent: …"). A cancel, an action and a decision never show it. Without the reason the M0 words stay; message text is never read ([ADR 0008 amendment](adr/0008-generative-ui-runtime.md#amendment-2026-12-24-gate-a-ga-2-the-error-reason-ui-milestone-m9)).
- **A `500`.** A command that gets a `500` (run start, retry and cancel, an action, an agent card, an approval decision) says `SERVER_ERROR_NOT_KNOWN` from `shared/constants/result-not-known.ts`: "The server had an error, so the result is not known. Check the case before you try again." The server answered, so "No answer from the server" and "That did not work" were not true. An answer that breaks the contract gets the same sentence. After an unexpected error of the page itself, a command of the case view and an approval decision say `UNEXPECTED_NOT_KNOWN`: "Something went wrong, so the result is not known. Check the case before you try again." Without any answer, a run start, a retry and a cancel say "No answer from the server, so the result is not known. Check the case before you try again."; "That did not work" stays for a refusal. The role change keeps its own words, which already say the result may not be known; sign-in and sign-out keep theirs, since retrying them is safe and they leave the page as it was. A failed read keeps its own wording.
- **Audit seconds.** `formatUtcDateTime(at, { seconds: true })` gives "23 Dec 2026, 22:56:04 UTC". Only the audit `Timestamp` (`features/audit/ui/timestamp.tsx`, the audit table and the case log) asks for it; every other time stays without seconds.
- **Not built in M9:** the surface-origin caption and run word (GA-1) and the fallback texts by reason (R-2). See the ADR 0008 amendment.

## Who made the case view (added 2026-12-24, UI milestone M9b)

- **One source.** `entities/session/constants/surface-captions.ts` holds the captions, `features/workspace/utils/awaiting-user-word.ts` the run word, and `features/workspace/api/surface-origin.ts` `trackSurfaceOrigin`. The origin comes from the server only (`SessionSnapshot.surfaceOrigin`, `surface.snapshot` `origin`); no text match and no order of events decides it. Absent or `unknown` claims nothing: no caption, and "Finished".
- **Captions** above the view, live and in the replay: `agent` "Composed by the AI agent. The server checked its form, not its claims."; both templates "Made by CaseLens from the case record." (short, because the notice inside the template already says why); `unknown` none. The replay adds "It is read-only here." The timeline names a template's step as the system's and an `unknown` one as "Stored the case view, revision N, without a record of who made it".
- **Run word** for `awaiting_user`, from the origin of the view on screen: `agent` "Ready for you to review", `template_model_off` "Finished without the AI model", otherwise "Finished". Every other status keeps its word.
- **Agreement.** `trackSurfaceOrigin` wraps the surface store the web gives the sequencer and the sequencer itself. A new view sets the origin to `unknown` before the store shows it; the origin of the event or snapshot that brought it is applied right after. So the word and the caption never claim the agent over a template, whichever of the run status and the view arrives first. The renderer is unchanged ([ADR 0011 status note](adr/0011-sse-gateway.md#status-note-2026-12-24-the-origin-of-a-view-in-the-event-payload-m9b-ga-1)).

## Design system foundation (added 2026-12-24, UI milestone M10)

- **Tokens.** `src/app/globals.css` defines 22 colours, 12 type roles, two radii and two shadows in `@theme`, with Tailwind's defaults cleared (`--color-*: initial` and the same for sizes, radii and shadows). The dark values are written twice, for `data-theme="dark"` and for `prefers-color-scheme: dark` without `data-theme="light"`; `globals.test.ts` proves both copies equal and every contrast pair in both themes. `tests/repo/src/design-tokens.test.ts` refuses a raw palette class, hex, `dark:`, default size, radius, shadow or `tabular-nums` in `src` and in `packages/renderer/src`.
- **Theme.** The root layout reads the `cl-theme` cookie and sets `data-theme` only for `light` or `dark`; without it the system decides. `shared/ui/theme-provider.tsx` holds the choice and writes the cookie; the control is in the account menu (`features/auth/ui/account-menu.tsx`). No inline script ([ADR 0009 amendment](adr/0009-frontend-stack.md#amendment-2026-12-24-design-system-packages-and-the-theme-cookie-ui-milestone-m10)). The signed-out screens (sign-in, `/`, not-found, the error page) get the theme from the cookie but show no control. There is no `global-error.tsx`; Next's built-in page for a root-layout failure has its own styles and no tokens.
- **Fonts.** `src/app/fonts.ts` loads Schibsted Grotesk (one variable file, 400 to 900, preloaded, size-adjusted Arial fallback) and IBM Plex Mono 400 and 500 (not preloaded, `ui-monospace` fallback) from `apps/web/fonts/` — outside `src/`, whose naming test refuses the files' names. Mono is for ids only, at 400 or 500: give a mono span `font-medium` where its parent is heavier. `html` sets `font-synthesis: none`, so the browser never fakes a weight or an italic; no file holds an italic. The e2e font scan (`tests/e2e/src/font-faults.ts`) checks every text element of the product pages, including a case page for each fake scenario.
- **Shared components.** `shared/ui/cn.ts`, `focus-ring.ts`, `field.ts`, `table.ts`, and Button with `class-variance-authority` ([shared/ui README](../apps/web/src/shared/ui/README.md)).

## Application shell (added 2026-12-25, UI milestone M11)

- **Where it lives.** `app/(app)/layout.tsx` (a Server Component) reads `cl-sidebar` and composes `SessionBoundary` and `SignOutProvider` from `features/auth` around `AppShell` from `features/navigation`, passing `AccountMenu` (auth) as a slot. So `navigation` never imports `auth` (`auth` imports `navigation` for the rail tooltip, the sidebar item's style and the shell place); `navigation` imports `approvals` for the count. Nothing of the shell is outside the session boundary.
- **No jump without the width.** CSS chooses the sidebar by width with a `rail` custom variant (`@custom-variant rail` in `globals.css`: a stored `rail` from 1024 px, or no choice between 1024 and 1359 px). The stored choice is only the `data-sidebar` attribute the server writes; script reads the widths (`hooks/use-viewport.ts`) only for the tooltips and the collapse control, never to set the size. Parts that differ in the rail use `rail:` classes; a control's two names are both in the HTML and CSS shows one.
- **Focus colour on the sidebar.** `[data-nav-surface]` sets `--color-focus` to the light teal in both themes (design system section 2); the sidebar, the top bar and the drawer carry the attribute.
- **Phone.** Below 1024 px the top bar is sticky and `html` gets `scroll-padding-top`, so a link target or a focused element is not hidden under it. The drawer is a Radix Dialog with `drawer-in` and `drawer-out` keyframes (180 ms) inside `motion-safe:`.
- **Menus and tooltips.** The account menu is a non-modal Radix DropdownMenu: a modal one hid the shell from assistive technology while it stayed focusable (axe `aria-hidden-focus`). Each rail tooltip carries its own Radix Tooltip provider and is not portalled, so the `rail:` classes and the sidebar's focus colour reach it.
- **Page frame and titles.** `shared/ui/page-frame.ts` and `<main id="content" tabIndex={-1}>` on every page; the skip link is the first element of `<body>` in the root layout. Route titles are `metadata`; a title set after loading goes through `usePageReference` (`shared/hooks/use-page-reference.ts`), which changes the text node of the title element Next.js rendered, so the next navigation still replaces it.
- **Marker colours.** Only the renderer's warning tones and `features/navigation/ui/count-marker.tsx` may use `mark`, `markink` or `markline` (`tests/repo/src/marker-colour.test.ts`).
- **Tests.** jsdom lacks `ResizeObserver` and pointer capture, which Radix menus need; `vitest.setup.ts` gives empty ones. A test that needs a width stubs `matchMedia` (`features/navigation/ui/app-shell.test.tsx`).

## Workspace panes (added 2026-12-25, UI milestone M12a)

- **CSS draws, script names.** `one-pane`, `two-panes` and `three-panes` in `globals.css` are variants on the `workspace` container (780 and 1200 px). They place and hide the panes, so the first painted frame is right without script. `hooks/use-pane-layout.ts` measures the same element with a `ResizeObserver` and only decides which tab roles fit; it repeats the two widths, and the e2e layout test fails when they part.
- **Hidden, not unmounted.** `ui/workspace-panes.tsx` renders each pane once in every layout. A new pane follows the same rule: no `condition ? pane : null` on the layout or the tab.
- **One way for the page to scroll.** The document scrolls with the case view. The side panes are sticky, at most as tall as the window, and focusable, so the keyboard can scroll them. On a phone the tabs are sticky below the top bar, and `scroll-padding-top` on `html` covers both.
- **Loading.** `case-workspace.tsx` draws the same panes while the case loads, so nothing shifts. The panes mount again once when it has loaded; the chosen tab is kept. A failed background read keeps the page, except a `403` or `404`.
- **Who wrote a sentence.** `entities/session/utils/message-author.ts` decides it from the log: an event only a model call can write proves the agent, the origin `template_model_off` proves CaseLens, and otherwise the label is "Reply". Never from the words. The workspace and the case log use the same function.
- **Trouble only.** `session-status.tsx` mentions the connection only when something is wrong. With no active run the server ends a stream once it has said everything, so `api/session-stream.ts` reports that end as `connecting`, not `reconnecting`; a read that then fails still counts as trouble.
- **Side effects.** `apps/web/package.json` lists its two files with side effects (`globals.css`, `instrumentation-client.ts`) in `sideEffects`, so a page no longer loads everything a feature's `index.ts` exports. A new module that must run only because it is imported has to be added there.

## Decisions in the case view (added 2026-12-25, UI milestone M12b)

- **The way to a passage.** `features/workspace/utils/passages.ts` knows the renderer's anchor (`passage-<element id>`) and its DOM event `caselens:show-passage`; `utils/reading-order.ts` finds the warnings and the reading order in the surface document the web already holds. Neither name is exported by the renderer; `passages.test.tsx` renders a view and fails when the two part. `investigation.tsx` opens the Case tab before it sends the event.
- **What sticks to the top** is known to the web only: `workspace-panes.tsx` sets `--passage-offset`, and the renderer uses it as the scroll margin of a passage.
- **The host's loaders keep their identity.** A renderer component loads again when its loader is a new function. `hooks/use-renderer-host.ts` therefore builds `loadDatasetPage` and `resolvePolicyClause` apart from the commands, whose identity changes after a cancelled approval. Before that, a cancelled dialog reloaded every table and moved the page.
- **"Not sent" without a renderer export.** A new identity of `describeAction` makes the cards ask for their effect again, which also lets a card be decided again after Cancel. Nothing is mounted again, so every draft keeps its text, and a card keeps the effect it shows until the new answer arrives. Since M12c the same signal follows every answer from the server; there is no new mount any more, so never put a `key` that changes with an answer on `SurfaceRenderer`.
- **Unsent changes (M12c).** `unsentChanges` in `utils/passages.ts` counts the changed replies, notes and forms by the attributes `data-unsent-reply`, `data-unsent-note` and `data-unsent-form` that the renderer sets; since U4, `beforeRun` of `hooks/use-run-question.ts` asks then, before every command that starts a run. A new command of that kind has to go through it.
- **Numbers on one line (M12c).** `shared/ui/unbroken.tsx` keeps a short order number or date together in the reading line, the record pane and dialogs. The renderer has the same rule for the case view; `passages.test.tsx` compares them. Such a text is split over elements, so a test reads it with `toHaveTextContent` or an accessible name, not `getByText`.
- **Marker colours:** `passage-link.tsx` is the fourth file allowed to use them.

## One format for dates and amounts (added 2026-12-26, UI milestone M13)

- **The renderer formats as the web does.** This replaces the sentence about the renderer under "One time format" above. It keeps its own code (`packages/renderer/src/format.ts`) and imports nothing from the web. `features/workspace/testing/formats.test.tsx` draws shared examples and compares them with `utc-time.ts` and `money.ts` in two process time zones; change a format on both sides, or that test fails.
- **Codes become words in the API,** where the rows of a dataset are served. A screen does not translate them again.
- **Numbers on one line, two more places.** The result notice and the texts of the activity pane go through `unbroken()`. `Notice` therefore wraps its text in one element, so that the icon and the text stay two items of the row.
- **Native date fields** keep the browser's own format.

## What the agent read (added 2026-12-26, UI milestone M13b)

- **The record pane says it from the event,** `previewRows` and `cutColumns` of `tool.finished`, never from today's limit in `contracts`: a run keeps what was true when it ran. An event without `previewRows` is older and had at most the first 5 rows, a number `utils/run-activity.ts` holds itself.
- **"The newest"** is said only of shipment events and customer history. For any other lookup the pane says "The agent saw 2 of the 3 rows", because a row in the middle can be the missing one.
- **A cut customer's message** has its own sentence; any other cut text is "Long text was cut".
- **A cut case subject** has its own sentence too (B100), and one sentence names both when both were cut.

## The weekday count and the late period (added 2026-12-27, GA-4 and GA-5)

- **The browser counts no days.** `WeekdayCount` and the late period of `Timeline` take the numbers and the list of days from the order's row, which both load through `loadDatasetPage` (`packages/renderer/src/components/order-record.ts`). The browser only checks that the list and the count agree and that the dates are valid; otherwise it draws nothing, or only the promise line.
- **An empty passage takes no room** (`empty:hidden`), so a count that isn't drawn leaves no gap.
- **Marker colours:** `weekday-count.tsx` of the renderer is the fifth file allowed to use them, for a day the agent questions.

## Approvals (added 2026-12-27, UI milestone M14)

- **The tab is in the address,** `/approvals?status=approved`, so Back and a reload work. `ApprovalQueue` reads it with `useSearchParams` and stands in a `Suspense`.
- **No Radix Tabs.** It writes `style` attributes into the server's HTML, and the Content-Security-Policy blocks them. `shared/ui/tab-list.tsx` implements the pattern instead (arrow keys, Home, End, one tab stop).
- **Who is signed in.** `useSignedInPersonQuery` is in `entities/person`, because `navigation` imports `approvals` for the waiting count. `features/approvals/ui/signed-in-approval-queue.tsx` uses it and gives the person to the queue.
- **A typed reason is not lost.** When a request settles while its reject dialog is open, `ReasonDialog` (`ended`) says what happened and keeps the text to copy. A reason that the server did not take stays on the case page until the next command goes out.
- **A card that is not available has no buttons.** While `describeAction` returns `{ unavailable }`, the card shows the reason and neither Approve nor Reject, and the reason takes the focus of a button that goes. A failed read keeps the buttons, and the replay keeps them disabled. A waiting request is rejected in the Record pane.
- **A rejected proposal is a person's decision (B113).** The server replaces the card with a `Text`. `caseViewRegistry` (`entities/session/ui/rejected-proposal.tsx`) replaces the renderer's `Text` component and shows such a text with the margin of a person, only when a stored action proves it. The case view and the replay both use it. The dialog stays open until the server has stored the rejection.
- **Dates on a phone.** The facts of a request stand below each other until the card is 600 px wide, so a date and its "UTC" stay on one line.
- **Marker colours:** `record-pane.tsx` is the sixth file allowed to use them, for the note that the customer's words were cut.
- **On a phone** the menu button shows the waiting count and says it in its name.

## Queue, policies, sign-in and an older reply (added 2026-12-27, UI milestone M15)

- **A table or a list, never both.** `shared/hooks/use-min-width.ts` asks the window (760 px) which one to draw. The cases are read in the browser, so the first frame has neither and nothing changes shape. The link's text is the subject, and its accessible name starts with the reference.
- **Counts say what they count.** The API gives no total, so the queue counts the loaded cases and says "Of the 100 cases loaded" when there are more.
- **Limits name no currency.** A policy stores none (design system, decision C), so `/policies` shows "50.00" with "In the currency of the order.".
- **A failed sign-in** is put into words by `features/auth/api/sign-in-problem.ts`, from the status and the code or the exact words of the API's answer. An answer it doesn't know is "Sign-in failed. Try again.".
- **The words for a case's type and status** are in `shared/constants/case-words.ts`, for the queue, the case page and the policies.
- **A reply that is older than a rejection.** `features/workspace/utils/reply-doubt.ts` compares the order of the events in the session's log and never reads the reply's words. The replay gives `DoubtedRepliesContext` nothing, so it shows no warning.
- **Marker colours:** `entities/session/ui/reply-warning.tsx` is the seventh file allowed to use them.
- **`pnpm dev` binds the web to `127.0.0.1`,** so Next.js prints the address that sign-in accepts.

## Audit, replay, settings and usage (added 2026-12-27, UI milestone M16)

- **State in the address without a server round trip.** The filters of `/audit` and the chosen step of the replay (`?step=`) are written with `window.history.pushState`, which Next.js follows in `useSearchParams`. A reload and Back find them again. Read `useSearchParams` below a `Suspense` in the page.
- **The replay groups by run.** A step belongs to the last `run.started` before it, so what a person did after a run stands under that run. The question comes from the messages of the session snapshot, under a query key of its own: the workspace starts from its cached snapshot, which this read must not make look fresh.
- **Decision jumps** stop at what a person requested, approved or rejected, not at what the server answered.
- **Two tabs below 1024 px,** Steps and View. Choosing a step opens the view and moves the focus to the step's line.
- **What a role may do** is written once in the web (`features/settings/constants/role-permissions.ts`) and compared with the server by `tests/repo/src/role-permissions.test.ts`, which runs the API's own rules with their imports replaced. The server decides; the table only says so.
- **Costs** are added as integers and turned into two decimals last (`features/usage/utils/usage-cost.ts`). They are in US dollars, because the model prices always are ([ADR 0014 amendment](adr/0014-phase-7-security-observability.md#amendment-2026-12-27-model-prices-are-in-us-dollars-b121)); the web writes "USD" itself. "Not complete" stands for a sum with a run that has no recorded cost, with how many where the server counts them. "(test)" stands only where every run was a test run; the server alone decides which runs are.
- **The cost chart is our own SVG.** Positions are attributes and colours are classes, so the page policy needs no exception. It is an image with a description, and the table below it holds the same numbers.
- **A failed first read (M17b)** of these four screens offers "Try again", which reads only what failed. There is none after a `400`, `403` or `404` (`isFinalAnswer` in `shared/api`) or a `401`, because a second try gives the same answer. The focus goes to the place of the answer, whose status says that it is loading, and a second failure is announced again. Since M17c the case list, the policies and the approvals do the same. The approvals keep the failure on the page while they poll, so it is announced once. After a read that worked, the focus goes to the heading of the policy version or its clauses, and stays at the place of the list on the other two.
- **Loading (M17c).** A page that is being read shows its sentence and, below it, `LoadingRows` from `shared/ui`. The approvals and the case view keep bars in their own shape.
- **UX states (2027-01-01).** This replaces M17c on every page; `LoadingRows` is gone. A page has a skeleton in its own shape, built from the parts in `shared/ui/skeleton.tsx` and kept in its feature. A failed later read keeps the content, with a warning. A pending button is `Button` with `pending` and `pendingWords`. An unknown result has the tone `warning`, not `problem`; a request that somebody else decided has `progress`. The first line of a message is what happened, cut from the feature's sentence by `shared/utils/title-and-detail.ts`, and the kind is a hidden word. While a decision is sent, `Notice` has the tone `sending`, a quiet line that keeps the place of the answer (`roomFor`). Sign-out always asks, and its dialog stays open until the answer comes; `useUnsentWarning` now only adds that unsent text will be lost.
- **UX states on every page (U2, 2027-01-01).**
  - Headings, filters and tabs that are already known appear at once. Only what is still read is a skeleton, and its heights are those of the loaded page at each width.
  - `canKeepContent` in `shared/api` decides whether a failed later read keeps the content: yes, unless the server answered for good (`400`, `403`, `404`) or the session ended.
  - "Try again" joins a request that is already on its way (`refetch({ cancelRefetch: false })`), so two fast clicks send one. It keeps filters, tab and input.
  - `app/(app)/error.tsx` shows the same words as `app/error.tsx`, but below the shell: an error in one page leaves the sidebar and the account menu. `loading.tsx` stays unused, because no page waits for data on the server.
- **Commands and dialogs (U3, 2027-01-01).**
  - The button of a command shows that it runs, also where the command starts in a dialog that has closed: the role of one member, one waiting request in the Record pane.
  - After a confirmation `Modal` gives the focus back to what opened it, unless the answer has already taken it. No caller needs an effect for that.
  - A dialog that stays open for its request is locked until the answer, or until the answer is slow (`shared/hooks/use-is-slow.ts`, 10 s). Then it can be closed. The request runs on, and the page says what became of it. Since B150 this holds for "Approve" and "Send reply" in the case view too, and a second `Notice` in the header says that the action still runs.
  - The account menu exists also when `/me` cannot be read: it is named "Account" and signs out as always.

## Homepage (added 2026-12-29)

- **`/` is public and static in content.** `features/home` has no client component, reads no session and sends no request to the API.
- **Marker colours:** `features/home/ui/case-excerpt.tsx` is the eighth file allowed to use them, for the open decision in the example.
