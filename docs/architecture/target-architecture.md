# CaseLens target architecture

- Date: 2026-12-03. Status: **accepted by the owner on 2026-12-03** with the changes in the [register](architecture-decision-register.md#owner-decisions-2026-12-03). Nothing here is implemented.
- Basis: [architecture assessment](architecture-assessment.md) (problems P-01 to P-12). Decisions: [decision register](architecture-decision-register.md) (D-xx). Steps: [migration roadmap](architecture-migration-roadmap.md) (M-x).
- Authority: accepted ADRs and `CLAUDE.md` hold until the owner approves a decision here. An approved decision becomes a new ADR or a dated amendment, together with the rule and test that enforce it.
- This version includes the challenge by the `software-architect` and `security-engineer` agents ([register, section E](architecture-decision-register.md#e-what-the-review-changed)).
- **Superseded in part on 2026-12-28:** [ADR 0015](../adr/0015-frontend-layers.md) adds `entities/` to the web app and `domain/`, `application/` and `infrastructure/` to two of its features. That replaces the row "Widgets and entities layers" in 15.1 for entities.

## 1. Vision

CaseLens keeps its shape: a modular monolith of one Next.js app, one Fastify process and one PostgreSQL database, organized by business feature on both sides, with vertical slices that layer internally only as far as each slice needs. The hybrid the task asks for already exists. The target does three things:

1. **Names the existing structure as the standard**, instead of a template, and adds no numeric folder thresholds.
2. **Turns four conventions into checks** where Phase 6 multiplies their call sites: response shaping (a route-wide test), the session lock (one helper plus a text test), services free of Better Auth, and the sweep's scope.
3. **Places the Phase 6 features** (actions and approvals, interactions, log, audit, usage, members, policies) so they grow along the same lines, and states the security rules the action path needs.

A folder structure is not the architecture. The architecture is the dependency direction, the ownership of each rule, and the data flow; sections 9 to 11 state them.

## 2. Core principles

These restate the [architecture principles](../claude-code/architecture-principles.md) as they apply to the target. They add no new principle.

1. **Business feature first.** A feature owns its routes, rules, queries, components and tests. Technical kind is a file name inside the feature, not a folder above it.
2. **Layers inside a slice, by responsibility, not by template.** Transport (route, component), application (service, query hooks), persistence (repository) and pure rules (named modules) are separate files. A folder appears only when the reader needs it (section 6).
3. **One source of truth per shape.** Wire shapes are contracts schemas. Row shapes are Drizzle types. Server-only shapes derive from one of the two.
4. **Composition in one place.** The API wires instances in `runtime.ts` and `app.ts`; slices import each other's types only. The web app composes features in `app/` pages.
5. **Ports only at real edges:** a vendor (`AuthPort`), the agent (`AgentRunner` and its four ports), external data (`CaseDataPort`) and, in Phase 6, external execution (`ActionExecutorPort`). Not around repositories.
6. **A rule that a tool can check is checked**; a rule that cannot be is named as a convention.

## 3. Frontend target (`apps/web`)

### 3.1 Tree

```text
apps/web/src/
├── app/                      routes only: layout, pages, per-segment error/not-found/loading (Phase 6)
│   ├── (auth)/sign-in/
│   ├── (app)/cases/  (app)/cases/[caseId]/  (app)/approvals/  (app)/policies/
│   │   (app)/audit/  (app)/usage/  (app)/settings/          Phase 6, each with its first screen
│   └── dev/components/       dev-only gallery
├── features/
│   ├── auth/                 sign-in; later `useMe` and role-based navigation
│   ├── cases/                case queue with filters
│   ├── workspace/            investigation, renderer host, session stream, run commands
│   ├── approvals/            approval queue and decision (Phase 6)
│   ├── policies/             policy list and detail (Phase 6; takes the policy reads out of workspace)
│   ├── audit/                decision log and run replay (Phase 6)
│   ├── usage/                usage per member and day (Phase 6)
│   └── settings/             members and roles (Phase 6)
└── shared/
    ├── api-client/           apiGet, apiSend, ApiError, ApiContractError
    ├── lib/                  Providers
    ├── sse/                  the only EventSource
    └── ui/                   Radix primitives and app-wide UI, e.g. button, request-problem (Phase 6)
```

### 3.2 Inside a feature

```text
features/<name>/
├── index.ts                  the only entry other code may import
├── components/               React components; `components/<group>/` when the flat folder is hard to scan (fourth level)
├── queries.ts                key factory, query options, query hooks, mutations
│   or <resource>-queries.ts  when it serves several resources and is hard to read (ADR 0009 amendment)
├── use-<x>.ts                other hooks
├── <concern>.ts              named plain modules (session-stream.ts), test doubles (fake-event-source.ts)
└── *.test.ts(x)              colocated
```

| Item                    | Responsibility                                          | May import                                                               | When                                                                     |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `index.ts`              | Deliberate public API: components and hooks others need | its own files                                                            | always                                                                   |
| `components/`           | Presentational and container components                 | own queries and hooks, `shared/*`, `@caselens/renderer`, contracts types | when the feature has a component                                         |
| `queries.ts`            | Server state: keys, options, hooks, mutations           | `shared/api-client`, contracts schemas                                   | when the feature reads the API                                           |
| `<resource>-queries.ts` | Same, one resource per file                             | as above                                                                 | when `queries.ts` serves several resources and is hard to read           |
| `use-<x>.ts`            | Non-query hooks binding plain modules to React          | own modules, `shared/*`                                                  | per hook, beside the feature; never a `hooks/` folder (root `CLAUDE.md`) |
| `<concern>.ts`          | Logic with no React (state machines, formatting rules)  | contracts types, `@caselens/renderer` types                              | per module                                                               |

### 3.3 Frontend decisions

| Topic                        | Decision                                                                                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature naming               | The product noun of the screen or module (PRD 3.1, 3.4): `cases`, `workspace`, `approvals`, `policies`, `audit`, `usage`, `settings`, `auth`. kebab-case                                                                                                  |
| Directory and file naming    | kebab-case folders and files; components export PascalCase from `.tsx`; hooks `use-<x>.ts` export `useX`; dynamic segments `[camelCase]` (unchanged, [frontend architecture](../frontend-architecture.md))                                                |
| Barrels                      | One per feature (`index.ts`). No barrel in `shared/` folders except `api-client/index.ts`; the root-layout chain imports specific files (ADR 0009 amendment)                                                                                              |
| Import aliases               | `@/` for anything that leaves the folder; relative inside a feature up to one level; packages by name (unchanged)                                                                                                                                         |
| Public and internal          | Everything not exported from `index.ts` is internal; enforced by `web-feature-isolation` and `web-feature-public-entry`                                                                                                                                   |
| Hooks                        | Query hooks in `queries.ts`; other hooks beside their feature as `use-<x>.ts`; a hook moves to `shared/` only with a second feature as consumer                                                                                                           |
| Queries and mutations        | Keep `queries.ts`. Split to `<resource>-queries.ts` when it serves several resources and is hard to read (ADR 0009 amendment). Policy reads leave `workspace/queries.ts` for `features/policies` (M-6); the rest splits only when it becomes hard to read |
| State                        | Three owners, unchanged: server state in TanStack Query, live run state in the renderer sequencer and store, local UI state in components. No global client store                                                                                         |
| Validation and forms         | Request bodies use contracts schemas through `apiSend`. A schema only a form needs waits for the ADR 0009 decision to add `zod` to the web app, then lives as `<form>-schema.ts` in the feature                                                           |
| Shared promotion             | A module moves to `shared/` when a second feature imports it. `shared/ui` holds primitives and app-wide UI with no feature knowledge; `RequestProblem` moves there (two consumers outside `auth`)                                                         |
| Server and Client Components | Pages and layouts are Server Components that render client feature entries; `'use client'` on the smallest component; no Server Actions, route handlers or BFF (ADR 0009)                                                                                 |
| Route-to-feature integration | A page imports one or more feature entries and composes them. Multi-feature composition lives in the page, not in a `widgets/` layer                                                                                                                      |
| Composition                  | Containers (data and stream) at the feature's top component; presentational children take props. A feature may import another feature's entry for a hook or leaf component, never to own its screen                                                       |
| Error states                 | `error.tsx` and `not-found.tsx` per segment in Phase 6 (ADR 0009 deferred table); request errors render through `shared/ui/request-problem`                                                                                                               |

## 4. Backend target (`apps/api`)

### 4.1 Tree

```text
apps/api/src/
├── main.ts  app.ts  runtime.ts  server.ts      composition root and process lifecycle (unchanged)
├── platform/
│   ├── auth/          Better Auth, AuthPort, authenticate, principalOf, auth mount (allowlisted, D-24), /me route (D-05)
│   ├── config/        the only environment reader
│   ├── errors/        AppError, envelope, error handler
│   ├── http/          API prefix, origin hook, health route, parseInput, cursors; later CSRF and rate-limit hooks
│   ├── logging/       Pino, request ids, redaction
│   ├── tracing/       OpenTelemetry (Phase 7; README today)
│   └── db/            README only; corrected (D-13)
├── features/
│   ├── audit/  cases/  datasets/  events/  organizations/  policy/  runs/  sessions/  snapshots/  surfaces/
│   ├── actions/       Phase 6: actions and approvals (README today)
│   └── usage/         Phase 6 usage view (README today)
├── scripts/           seed, migrate, reset, agent scripts
└── testing/           integration harness and *.int.test.ts suites
```

### 4.2 Inside a slice

```text
features/<name>/
├── index.ts           types and factories other slices and the composition root may use
├── routes.ts          Fastify plugin: parse input, principal, call service, parse the response
├── service.ts         authorization, orchestration, transactions, row-to-shape mapping
├── repository.ts      Drizzle queries through @caselens/db; organizationId first
│   or <resource>-repository.ts   when one file is hard to read and its tables have separate consumers
├── <rule>.ts          pure rules and state transitions (decide-action.ts, ending.ts)
├── <concern>.ts       other named modules (executor.ts, gateway.ts, redact.ts)
└── *.test.ts          colocated unit tests of pure modules
```

| Layer           | Responsibility                                                         | May import                                                                                                                 | Must not                                                   |
| --------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `routes.ts`     | HTTP: input parsing, principal, status code, response parse            | own service type, `platform/auth` (`principalOf`), `platform/http`, `platform/errors`, contracts                           | decide authorization, open transactions, query             |
| `service.ts`    | Use cases: authorization, transactions, calls to other slices, mapping | own repository and rules, other slices' types, `platform/errors`, `platform/http` cursors, contracts, `@caselens/db` types | load `platform/auth` at runtime; return raw rows           |
| `repository.ts` | Queries; returns rows or explicit projections                          | `@caselens/db`, contracts types                                                                                            | authorize, call another slice, read another slice's tables |
| `<rule>.ts`     | Pure decisions over plain values                                       | contracts types                                                                                                            | I/O of any kind                                            |

**Decisions the task asks for, stated plainly:**

- **Controllers:** none. `routes.ts` is the handler layer; it holds no business logic. A handler that grows past input, principal, one service call and a status is a sign the service is missing a method.
- **Request and response DTOs:** the contracts schemas. Validation at the route with `parseInput`; response shaping by the route's explicit `Schema.parse`, pinned for every route by a response-shape test (D-03). A JSON-typed field is projected in the service, because the parse does not strip inside a record (D-02).
- **Application services:** `service.ts`, split into named modules only when it becomes hard to read. Process maintenance in `runs` stays in its service, narrowed by type and by explicit sweep scope (D-07).
- **Domain services:** pure modules named for the rule, colocated in the slice, unit-tested. No `domain/` folder: the ADR 0001 amendment says the fourth level adds no layer.
- **Repository interfaces:** none. Repositories are concrete functions over `@caselens/db`; ADR 0007 accepts the Drizzle coupling, and tests use PostgreSQL. Interfaces exist where a second implementation exists (ports, section 2).
- **Repository return types:** the Drizzle row type for whole rows, an explicit `Pick` or select projection when a caller needs a subset (`StoredEvent` already does this). Never a domain class.
- **Mappers:** one function per entity beside the service that owns the row (`toCase`, `toRunSummary`). Mapping happens in the service; the route's parse is the last filter for declared objects.
- **Transactions:** opened by services. A transaction that writes session state is opened by `sessions.inLockedTransaction`, which locks first; a text test allows no other `.transaction(` in features except named, reviewed sites (D-04).
- **Dependency injection:** explicit composition in `runtime.ts` and `app.ts`, `Pick<>` dependency types, Fastify plugin options for routes. No container; Fastify decorators only for request-scoped values (`principal`).
- **Error handling:** services throw `AppError` factories for client errors; internal invariant failures throw ordinary errors that become `500` (D-05). One handler maps both.
- **Authentication and authorization:** authentication in the `preHandler` (`platform/auth`), authorization in services from the `Principal`, never from the body.
- **Feature exports:** `index.ts` exports route plugins and service factories for the composition root, and **types** for other slices.
- **Cross-feature communication:** a slice calls another through the instance the composition root injects, typed by `Pick<OtherService, …>`. Never another slice's repository or tables (PRD 7.4).
- **Background jobs:** in-process timers owned by the slice whose state they sweep, started from `main.ts` (reaper today; approval expiry in Phase 6; execution recovery only once a non-mock executor exists). Each cross-organization sweep is named for its scope (`reapAll`), gets its own ADR 0007 amendment, guard and two-organization test (D-07, D-15). A queue only on the PRD 5.4 trigger.
- **External integrations:** behind ports defined where the domain needs them (`ActionExecutorPort` in `features/actions`), implemented by an adapter wired in `runtime.ts` (the Phase 6 mock executor).

### 4.3 `platform/` defined

`platform/` holds **application-wide technical capabilities that features use and that know no feature**. Each module isolates one concern or one vendor. It is not for business code shared by two slices; that goes through a slice's `index.ts`.

| Concern                      | Where                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| Application composition      | `main.ts`, `runtime.ts`, `app.ts`, `server.ts`                                            |
| Cross-cutting infrastructure | `platform/{http,errors,logging,tracing,config}`                                           |
| External vendor integrations | `platform/auth` (Better Auth); `@caselens/db` (Drizzle, `pg`); `@caselens/agent` (AI SDK) |
| Shared application utilities | `platform/http` (input parsing, cursors)                                                  |
| Business feature logic       | `features/*` only                                                                         |
| Background processing        | the owning slice, started by `main.ts`                                                    |

Keep the name `platform`. It is accurate, recorded in ADR 0001 and the PRD, and a rename would touch every slice for no behavioural gain.

### 4.4 Phase 6 placement

| Phase 6 capability (PRD 10.1, 8.3)                                                          | Slice           | Reason                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /sessions/:id/actions`, action registry, `decideAction`, executor port, mock executor | `actions`       | PRD module "Actions and approvals"; owns the `actions` and `approvals` tables                                                                                                                                                                           |
| `GET /approvals`, `POST /approvals/:id/decision`, expiry                                    | `actions`       | Same tables and state machine; split into `approvals` only if the slice reaches the size of `runs`                                                                                                                                                      |
| `POST /sessions/:id/interactions` (agent-routed)                                            | `runs`          | An agent interaction starts a run through `startRun`                                                                                                                                                                                                    |
| `GET /sessions/:id/log`                                                                     | `events`        | Reads the event log with the stream's visibility rule                                                                                                                                                                                                   |
| `GET /audit`                                                                                | `audit`         | Owns `audit_log`                                                                                                                                                                                                                                        |
| `GET /usage`                                                                                | `usage`         | README-only slice exists                                                                                                                                                                                                                                |
| `GET /members`, `PATCH /members/:id`                                                        | `organizations` | Membership belongs to the organization; audited writes go through our endpoint and a new `AuthPort` method, so Better Auth stays in `platform/auth`; the last-admin guard is in the service; Better Auth's own member endpoints are closed (D-08, D-24) |
| Effect summary read for `describeAction`                                                    | `actions`       | The summary is server-written from the stored surface (ADR 0008, PRD 3.9)                                                                                                                                                                               |

## 5. Shared packages

No package is added, removed, merged or moved. Their responsibilities stay as ADR 0002 and ADR 0008 state them.

| Package     | Responsibility                                               | Public API rule                               | Change proposed                                                                                           |
| ----------- | ------------------------------------------------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `contracts` | Every wire schema and inferred type; ids; limits             | Gate A: additive only, after approval         | Phase 6 additions through the Gate A review (D-19 adds an export snapshot test). No more behaviour tables |
| `catalog`   | Component definitions, validation, reducer, fallback         | Gate A with JSON Schema snapshots             | none                                                                                                      |
| `renderer`  | Browser runtime, components, sequencer                       | Gate A                                        | none; export snapshot test (D-19)                                                                         |
| `agent`     | Runners, ports, toolbox, prompts; only AI SDK importer       | exports what the API needs, incl. test models | none                                                                                                      |
| `db`        | Schema, migrations, client, operators; only Drizzle importer | exports tables, client, operators             | Phase 6 migrations for actions and approvals                                                              |
| `fixtures`  | Synthetic data                                               | data only                                     | Phase 6 fixtures for actions                                                                              |
| `evals`     | Eval runner (Phase 7)                                        | —                                             | Phase 7                                                                                                   |
| `config`    | Tooling presets                                              | tooling files only                            | new boundary rules live in `.dependency-cruiser.cjs`, not here                                            |

## 6. Feature organization conventions

1. A feature starts as `index.ts` plus the files it needs. No folder exists without a file.
2. The recorded rules stay as written, with no numbers added: a feature holds what it needs (ADR 0001 amendment); `queries.ts` splits when it serves several resources and is hard to read (ADR 0009 amendment); the fourth folder level groups files and adds no layer (ADR 0001 amendment). The one optional grouping folder is web `components/<group>/`.
3. Never: `utils`, `helpers`, `constants`, `services`, `hooks`, `types` folders (root `CLAUDE.md`), nor `dto`, `mappers`, `controllers`, `domain` folders (layer templates).
4. A module is named for what it does. The names in sections 3.2 and 4.2 are the vocabulary; a new kind of module gets a name that states its responsibility.
5. Depth: at most 4 folders inside any `src/`, route groups excluded, checked in `apps/web/src` (D-10).

A first draft proposed numeric thresholds per folder. The review rejected them: `hooks/` conflicts with `CLAUDE.md`, `domain/` is a layer, and `runs/repository.ts` (3 tables) and `workspace/queries.ts` (5 resources) already exceed the numbers without being hard to read.

## 7. Directory structures

Sections 3.1, 3.2, 4.1 and 4.2 are the proposed structures. Compared with today they add `apps/web/src/features/policies/`, the `shared/ui` files and the Phase 6 feature files, and move `meRoutes` into `platform/auth` (D-05). They add no backend folder and remove nothing except stale README text.

## 8. Responsibilities of each layer

Covered by the tables in sections 3.2, 3.3, 4.2 and 4.3. In one line each:

- **`app/` (web):** routing, metadata, layout chrome, composition of feature entries.
- **`features/` (web):** a product screen or module: its components, queries, hooks and logic.
- **`shared/` (web):** code two features use, with no feature knowledge.
- **Composition root (API):** creates instances, wires them, owns the process lifecycle.
- **`platform/` (API):** feature-agnostic technical capabilities.
- **`features/` (API):** a business capability: its routes, rules, transactions and queries.
- **Packages:** boundaries the apps share or a vendor that must stay isolated.

## 9. Dependency rules

| Boundary                          | Permitted                                                         | Prohibited                                                 | Public API                             | Type-only imports       | Cycles prevented by               | Enforcement                                                                                                |
| --------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------- | ----------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Web `app/` → features             | `app` imports a feature's `index.ts`                              | deep imports; a feature importing `app`                    | `features/<name>/index.ts`             | allowed                 | `no-circular`                     | **Enforced:** `web-feature-public-entry`, `web-features-no-app`                                            |
| Web feature → feature             | through `index.ts`, for hooks and leaf components                 | deep imports; owning another feature's screen              | `index.ts`                             | allowed                 | `no-circular`                     | **Enforced:** `web-feature-isolation`. Screen ownership: convention                                        |
| Web feature → shared              | any `shared/*` file                                               | `shared` importing `app` or features                       | file paths (no barrels but api-client) | allowed                 | direction rule                    | **Enforced:** `web-shared-no-app-or-features`                                                              |
| Web → packages                    | `renderer`, `contracts`; `catalog` types only                     | `agent`, `db`, `apps/api`                                  | package entry                          | `catalog` only as types | workspace graph                   | **Enforced:** `workspace-graph:apps/web`, `web-catalog-type-only`, `public-entry-only`                     |
| API feature → feature             | `import type` from `index.ts`; instances via the composition root | value imports; repositories or tables of another slice     | `index.ts`                             | **required**            | `no-circular` (sees type imports) | **Enforced:** `api-feature-isolation` (entry). Type-only: **proposed rule** `api-feature-type-only` (D-06) |
| API feature → platform            | routes → auth, http, errors; other feature files → http, errors   | non-route feature files loading `platform/auth` at runtime | module `index.ts`                      | allowed                 | direction rule                    | **Proposed rule** `api-feature-no-auth-runtime` (D-06), after M-3                                          |
| API platform → features           | none                                                              | any import                                                 | —                                      | —                       | direction rule                    | **Proposed rule** `api-platform-no-features` (D-06); true today                                            |
| API composition root → everything | `main`, `app`, `runtime` import features and platform             | features importing the composition root                    | —                                      | —                       | `no-circular`                     | Convention; true today                                                                                     |
| Apps → packages                   | the ADR 0002 table                                                | anything else                                              | `src/index.ts` via the exports map     | per rule                | workspace graph                   | **Enforced:** `workspace-graph:*`, `public-entry-only`, `no-relative-cross-package`                        |
| Package → package                 | the ADR 0002 table                                                | anything else; vendors outside their package               | `src/index.ts`                         | allowed                 | `no-circular`                     | **Enforced:** workspace graph and vendor rules                                                             |

Every new rule travels with a violation in the fixture monorepo of `tests/repo/src/boundaries.test.ts`, so a rule that cannot fire fails the test.

## 10. API contracts and DTO design

| Model                        | Where it lives                                                                              | Who validates                                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| HTTP request DTO             | contracts (`StartRunRequest`, `CaseParams`, …)                                              | route, `parseInput` → `400 validation_failed`                   |
| HTTP response DTO            | contracts (`RunResponse`, `Case`, …)                                                        | route `Schema.parse`, pinned by a test (D-03); browser again    |
| Application input and output | service signatures typed with contracts types and `Principal`                               | TypeScript; internal schemas `parse` → `500` on a bug (D-05)    |
| Domain model                 | not separate; pure rules take contracts types or rows                                       | —                                                               |
| Persistence model            | Drizzle row types in `@caselens/db`, re-exported by repositories as `<Entity>Row`           | database constraints                                            |
| Server-only shapes           | derived from contracts `Run` plus the picked `RunRow` fields (`model`, `budgets`, …) (D-20) | TypeScript                                                      |
| Error contract               | contracts `ErrorEnvelope`, `ErrorCode`                                                      | `platform/errors`; browser `ApiError`                           |
| Event contract               | contracts `ServerEvent`, `EVENT_PAYLOADS`                                                   | written through `appendServerEvent`; re-validated on the stream |

- **Transformations** happen once, in the service (`toCase`: row → contract shape, `Date` → ISO string). The response parse then removes undeclared keys at every declared object level and fails loudly on a wrong type. It does **not** strip inside `z.record` fields (`JsonObject`: dataset rows, audit `details`, surface props and state); those are projected explicitly in the service that fills them (D-02).
- **No duplicate DTOs.** A backend-only DTO type is allowed only for a server-only response field set that contracts must not hold; none exists today.
- **Versioning and compatibility:** routes stay under `/api/v1`. Contract changes are additive (Gate A); a breaking wire change would be `/api/v2` or a new `schemaVersion`, a separate decision.
- **Client inference:** none generated. The web app imports the same schemas, which is cheaper than code generation at this size.
- **Gate A:** every proposal that adds a contracts or renderer export (the Phase 6 action and approval schemas, `ErrorCode` members such as `action_denied`, new `ServerEvent` members `action.result` and `approval.updated`) goes through the ADR 0008 review: list, approve, add only, search enum consumers, record. This document approves nothing.

## 11. Data flow examples

### 11.1 Built today: start a run (`POST /sessions/:id/messages`)

```text
RunControls (features/workspace/components/run-controls.tsx)
  ↓ useStartRun → apiSend('POST', /sessions/:id/messages, body, StartRunResponse)   features/workspace/infrastructure/queries.ts
  ↓ contracts StartRunRequest / StartRunResponse                                       packages/contracts/src/sessions.ts
runsRoutes  parseInput(SessionParams), parseInput(StartRunRequest), principalOf       features/runs/routes.ts
  ↓ sessions.getVisibleSession(principal, id)       visibility → 404 if foreign or hidden
runs.startRun(principal, input)                                                       features/runs/service.ts
  ↓ db.transaction: sessions.lockSession → insert message, run → appendServerEvent(run.started) → audit
  ↓ repository writes (runs, messages) through @caselens/db                            features/runs/repository.ts
PostgreSQL ── NOTIFY after commit → events gateway → SSE → sequencer → surface store
  ↑ StartRunResponse.parse({ run, messageId, duplicate })   strips model, budgets, cost
```

### 11.2 Target for Phase 6: execute an offered action (`POST /sessions/:id/actions`)

Illustrative; the exact names are Gate A and Phase 6 decisions.

```text
ApprovalCard click (renderer) → host.dispatch(interaction route 'action')           features/workspace/use-renderer-host.ts
  ↓ useExecuteAction → apiSend('POST', /sessions/:id/actions, { idempotencyKey, surfaceId, elementId, args, surfaceRev })
actionsRoutes  parseInput(SessionParams, ActionRequest), principalOf                features/actions/routes.ts
  ↓ actions.execute(principal, request)                                              features/actions/service.ts
  ↓ sessions.getVisibleSession(principal, id)      hidden or foreign → 404, before any replay lookup
  ↓ Tx A: sessions.inLockedTransaction(org, session)
  │   key row for (org, session, key)? same actor and request hash → stored result;
  │     other actor or hash → 409; status executing → "in progress", port not called
  │   load this session's STORED surface; unknown surfaceId → 404; surfaceRev mismatch → 409
  │   request args differ from the stored ones → rejected; only stored args are used
  │   targets resolved from the session's case, scoped by org
  │   registry validates args against server data; effect summary computed from them
  │   decideAction(role, limits, action) → execute | needs_approval | deny            features/actions/decide-action.ts (pure)
  │   write action (status executing, attempt 1) or approval, appendServerEvent, audit; commit
  ↓ outside any transaction: ActionExecutorPort.execute(actions.id as key, organizationId, stored args)
  ↓ Tx B: inLockedTransaction → UPDATE … WHERE status = 'executing' AND attempt = n;
  │   action.result event, patch card, audit
ActionResponse.parse(result) → reply
```

An approval decision follows the same path with a conditional update (`status = 'pending_approval' AND expires_at > now()`), the approver looked up by `(organizationId, approvalId)`, required to see the case and never the requester, limits from the policy active at decision time, and the requester re-authorized before execution (D-17, D-23). The request fields and the executor input are decided in [ADR 0013](../adr/0013-actions-and-approvals.md).

## 12. Error handling

| Situation                            | Server                                                              | Browser                                                |
| ------------------------------------ | ------------------------------------------------------------------- | ------------------------------------------------------ |
| Invalid request input                | `parseInput` → `AppError` `400 validation_failed` with issues       | `ApiError` with `code` and `issues`; form shows issues |
| Not signed in, forbidden, missing    | `401`, `403`, `404` (foreign and missing are the same `404`)        | `RequestProblem` in `shared/ui`; signed-out link       |
| Conflict (state changed)             | `409 conflict`                                                      | "The run changed in the meantime" pattern; refetch     |
| Internal invariant broken            | plain `Error` → `500 internal_error`, logged with request id (D-05) | generic message; query retry once                      |
| Response does not match its contract | route `Schema.parse` throws → `500`, logged                         | `ApiContractError`, never retried                      |
| Stream problems                      | `204`, `4xx` on open; damaged log ends the stream                   | sequencer resync from snapshot (ADR 0012)              |
| Phase 6 denial of an action          | `403 action_denied` (new `ErrorCode` member, Gate A)                | card shows the server's reason                         |

## 13. Testing architecture

| Level           | Owns                                                                                                      | Lives                                  |
| --------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Unit            | pure modules: contracts, catalog, sequencer, `decideAction`, limit logic, run ending                      | colocated `*.test.ts`                  |
| Component       | web features and renderer components, by role and text (Testing Library)                                  | colocated `*.test.tsx`                 |
| API integration | routes, services and repositories against PostgreSQL: isolation, authorization, locks, idempotency, audit | `apps/api/src/testing/*.int.test.ts`   |
| Contract        | catalog JSON Schemas; export lists of `contracts` and `renderer` (D-19); response shape per route (M-1)   | colocated in packages; API integration |
| End to end      | the five PRD journeys with the fake runner                                                                | `tests/e2e`                            |
| Architecture    | boundary rules with fixtures; naming and depth in `apps/web/src`; lock-first and sweep-call text tests    | `tests/repo`; colocated in the API     |

Testing Library's principle applies to web tests: "The more your tests resemble the way your software is used, the more confidence they can give you." API services stay tested through PostgreSQL, because their rules are transactional; only pure modules get unit tests.

## 14. Security and tenant isolation

### 14.1 Invariants every proposal preserves

| Invariant                                                                                                                                                             | Evidence                                                                                                                | Mechanism today                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Every repository function is scoped by `organizationId`; `findStale` is today's one exception, and each new cross-organization sweep needs its own ADR 0007 amendment | `apps/api/CLAUDE.md`; [ADR 0007](../adr/0007-phase-2-backend.md) amendment; `runs/repository.ts:189`                    | `isolation.int.test.ts`, `reaper-scope.int.test.ts`, `runs/reaper.test.ts`, composite FKs |
| Foreign, hidden and missing records give the same `404` status; the message differs in one place (`datasets/service.ts:91-92`, D-26)                                  | `sessions/service.ts:83-92`; [ADR 0011](../adr/0011-sse-gateway.md) routes                                              | `authorization.int.test.ts`, `run-routes.int.test.ts`                                     |
| A session-state transaction locks the session row first, including writers that only insert an FK to `sessions`                                                       | [ADR 0011](../adr/0011-sse-gateway.md), session lock order; `packages/db/src/product-schema.ts`                         | `run-locks.int.test.ts`; D-04 adds a helper and a text test                               |
| Executor writes are fenced by run attempt                                                                                                                             | ADR 0011, executor fencing; `runs/executor.ts:169-175`                                                                  | `executor-fence.int.test.ts`                                                              |
| `seq` is assigned under the lock and committed with its event; `NOTIFY` is transactional                                                                              | [ADR 0007](../adr/0007-phase-2-backend.md) event seq; ADR 0011 wake-ups                                                 | `events.int.test.ts`, `event-stream.int.test.ts`                                          |
| Only `agent` imports the AI SDK; only `db` imports Drizzle and `pg`; only `platform/auth` imports Better Auth; only `platform/config` reads env                       | [ADR 0002](../adr/0002-package-boundaries.md); `.dependency-cruiser.cjs:69-90`; `packages/config/eslint/index.js:16-58` | `pnpm check:boundaries`                                                                   |
| The renderer is browser-only; the web app owns `EventSource`                                                                                                          | ADR 0008; [ADR 0009](../adr/0009-frontend-stack.md) SSE; `shared/sse/open-event-source.ts`                              | `renderer-browser-only` (enforced); `EventSource` ownership (convention)                  |
| Gate A: frozen schemas, additive exports after review                                                                                                                 | [ADR 0008](../adr/0008-generative-ui-runtime.md)                                                                        | catalog snapshots; review for `contracts` and `renderer`                                  |
| Server Components for shells; data fetched in the browser; no Server Actions, BFF or route handlers                                                                   | ADR 0009                                                                                                                | `web-no-route-handlers` (enforced); Server Actions (convention)                           |
| Model output, tool results and customer text are untrusted                                                                                                            | ADR 0008, [ADR 0010](../adr/0010-agent-integration.md)                                                                  | tests of current code; no lint for `dangerouslySetInnerHTML`                              |
| The agent has no tool that acts                                                                                                                                       | ADR 0010                                                                                                                | review; `PHASE_TOOLS` has no acting tool                                                  |
| The owner runs every git write; the 24-hour release-age gate stays                                                                                                    | root `CLAUDE.md`; [ADR 0004](../adr/0004-runtime-and-versions.md), ADR 0009                                             | Claude Code guards; CI release-age step                                                   |

### 14.2 What the target adds

- **A route-wide response test (D-03)** pins the strip that keeps server fields private for every registered route and every success status, at any depth. JSON-typed fields are projected explicitly (D-02), because the strip does not reach inside them.
- **`inLockedTransaction` (D-04)** gives Phase 6's writers lock-first by construction; a text test catches a transaction opened elsewhere.
- **Narrow run commands and an explicit sweep scope (D-07)** keep the cross-tenant sweep out of a route's type and make "every organization" a named call, not a missing field.
- **Phase 6 actions** are server-bound (D-23): visibility first, targets and executed arguments from server data (request arguments are only compared), a surface revision check, conditional approval updates with database-time expiry. Idempotency keys are scoped by organization and session and bound to the actor; the executor port gets the action row id as its key, and the organization (D-14, D-23). Execution is fenced by attempt. The expiry sweep is a recorded cross-organization exception; the recovery sweep is deferred (D-15).
- **Tenant scoping changes in one way:** the approval-expiry sweep is a new cross-organization query, recorded in the ADR 0007 amendment and tested when built. No proposal touches untrusted-output handling, secrets or Gate A's frozen schemas.
- **Proposed for the threat model** (from the security review; recommendation, not verified in this document): `organizationId` only from the `Principal`; `audit_log` append-only through the restricted role; the origin check on mutating routes and Better Auth's own check; server-bound ids for actions; server-written effect summaries; `5xx` without the original message; SSE re-authorization at keepalive; logger redaction of auth headers; explicit projection of JSON-typed response fields.

## 15. Trade-offs and rejected alternatives

### 15.1 Patterns, each against "leave as it is"

| Pattern                        | Verdict                    | Evidence and cost compared with leaving it                                                                                                                                                                                                                        |
| ------------------------------ | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature-based architecture     | **Adopt (already)**        | Both apps are organized by feature today. Leaving it is the recommendation                                                                                                                                                                                        |
| Vertical slice architecture    | **Adopt (already)**        | API slices own route to repository; `snapshots` is a read slice composing four others. No change                                                                                                                                                                  |
| Layered architecture           | **Selectively apply**      | Route, service, repository and pure rule files inside a slice exist. More layers (controller, DTO, mapper) add files with no new responsibility (assessment, section 6)                                                                                           |
| Modular monolith               | **Adopt (already)**        | ADR 0001; enforced graph. Splitting services is rejected: one team, one database, no measured scaling need                                                                                                                                                        |
| DDD concepts                   | **Selectively apply**      | Keep the ubiquitous language (case, session, run, surface, action, approval). Treat the session as the consistency boundary (its row lock orders all writes). Reject entity classes, aggregate repositories, domain-event infrastructure: no behaviour needs them |
| Dependency inversion           | **Selectively apply**      | Ports where a second implementation or a vendor exists (auth, agent, case data; action executor in Phase 6). Not for repositories: one implementation, tested against the real database                                                                           |
| Dependency injection           | **Adopt (already)**        | Explicit composition with `Pick<>` types; tests replace dependencies through `runtime.ts` options. A container is rejected: 108 lines of wiring are readable and typed                                                                                            |
| Ports and adapters (hexagonal) | **Selectively apply**      | At the edges listed above only. Wrapping Fastify or Drizzle would add adapters with one implementation                                                                                                                                                            |
| Clean architecture             | **Reject as structure**    | Keep its dependency rule (inner code knows nothing of HTTP), which D-06 starts to enforce. Concentric folders, use-case classes and presenters would triple the file count of every slice                                                                         |
| Widgets and entities layers    | **Reject**                 | Zero files fit (assessment, section 6.2). Pages compose features                                                                                                                                                                                                  |
| DTOs                           | **Contracts are the DTOs** | A backend DTO layer would duplicate contracts and Gate A would then guard the wrong copy                                                                                                                                                                          |
| Mappers                        | **Keep as functions**      | Five mapping functions beside their service. A folder or class adds indirection only                                                                                                                                                                              |
| Domain services                | **Selectively apply**      | Pure, named, unit-tested modules for decisions (`decideAction`, run ending) when Phase 6 needs them                                                                                                                                                               |

### 15.2 Considered and rejected

| Alternative                                                                                                        | Why not                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| The task's feature template (`api/`, `hooks/`, `model/`, `services/`, `types/`, `utils/`, `validation/`)           | Counts of 0 to 3 files per folder; `services`, `types`, `utils` are names ADR 0001 rejects for good reason                                |
| Backend `controllers/`, `dto/`, `mappers/`, `models/`, `repositories/`, `routes/`, `schemas/`, `services/` folders | One file each per slice today; a folder per file kind is a layered template, not a slice                                                  |
| Rename `platform` to `infrastructure` or `shared`                                                                  | Accurate name, recorded in ADR 0001 and the PRD; rename touches every slice                                                               |
| `@fastify/type-provider-zod` or a Zod type provider dependency                                                     | Adds a dependency for typing the routes already get from contracts; the response test (D-03) needs none                                   |
| PostgreSQL row-level security now                                                                                  | PRD 8.2 defers it; needs per-transaction settings on every call. Revisit in the Phase 7 threat review                                     |
| A seven-file split of `runs` (prior art)                                                                           | The defect is reachability, fixed by narrow types and an explicit sweep scope (D-07); the rest is readability work without a failing need |
| Server-side data fetching in Next.js                                                                               | Rejected by ADR 0009; its escape hatch waits for a Phase 7 measurement                                                                    |
| Replacing Axios                                                                                                    | Owner decision (ADR 0009 amendment); no new evidence                                                                                      |

### 15.3 Leave as is

`platform` and its name; the composition root; `routes.ts`/`service.ts`/`repository.ts` per slice; type-only cross-slice imports; integration suites in `src/testing`; contracts as the only wire schema; `components/` and `queries.ts` in web features; one feature barrel; `@/` alias rules; the four-level depth limit; source-exported packages; Axios transport; TanStack Query plus sequencer state ownership; `PHASE_TOOLS` where it is; test models exported by `agent`.

## 16. References

Official documentation, read 2026-12-03. Framework requirements are marked **R**; everything else in this document is an architectural recommendation.

| Source                                                                                                                                                                                               | Used for                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Next.js 16.4.6, "Project structure", bundled at `apps/web/node_modules/next/dist/docs/01-app/01-getting-started/02-project-structure.md`                                                             | Next.js is "unopinionated" about organization; `components` and `lib` are "generalized placeholders"; files colocated in `app` are not routable (**R** for routing only) |
| Fastify, [Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)                                                                                     | Output schemas "help prevent accidental disclosure of sensitive information"; `setSerializerCompiler`                                                                    |
| Fastify, [Encapsulation](https://fastify.dev/docs/latest/Reference/Encapsulation/), [Plugins guide](https://fastify.dev/docs/latest/Guides/Plugins-Guide/)                                           | Plugin scopes and decorators; no prescribed application folder structure                                                                                                 |
| Fastify, [Type Providers](https://fastify.dev/docs/latest/Reference/Type-Providers/)                                                                                                                 | Type providers infer types from route schemas; considered and rejected (15.2)                                                                                            |
| Turborepo, [Structuring a repository](https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository), [Internal packages](https://turborepo.dev/docs/core-concepts/internal-packages) | Package entrypoints through `exports`; Just-in-Time (source) versus compiled packages                                                                                    |
| pnpm, [Workspaces](https://pnpm.io/workspaces), [minimumReleaseAge](https://pnpm.io/settings/dependency-resolution#minimumreleaseage)                                                                | `workspace:*`; the default 1440-minute release age the repository keeps                                                                                                  |
| Drizzle ORM, [Transactions](https://orm.drizzle.team/docs/transactions), [Type inference](https://orm.drizzle.team/docs/goodies)                                                                     | Transactions and savepoints; `$inferSelect` row types                                                                                                                    |
| Testing Library, [Guiding principles](https://testing-library.com/docs/guiding-principles)                                                                                                           | Behaviour-oriented component tests                                                                                                                                       |
| Vitest, [Projects](https://vitest.dev/guide/projects)                                                                                                                                                | Considered for the API's unit and integration configs; the two config files stay                                                                                         |
| React, [Sharing state](https://react.dev/learn/sharing-state-between-components), [You might not need an Effect](https://react.dev/learn/you-might-not-need-an-effect)                               | State at the closest common parent; derive instead of storing                                                                                                            |
| TypeScript 3.8, [Type-only imports](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-3-8.html)                                                                                  | `import type` is fully erased: why type-only cross-slice imports carry no runtime coupling                                                                               |

Note (2026-12-25): the `dev/components/` gallery in section 3's tree was removed because the owner does not use it.
