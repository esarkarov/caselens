# Web folder and coding standard

**The owner's current prompt comes first,** also before this standard: [root rule](../../../CLAUDE.md#the-owners-prompt-comes-first).

**Status:** Approved by the owner, 28 December 2026. It turns the [architecture decision](architecture-decision.md) into working rules.
**Today:** the code follows this standard. A file moves only with the owner's approval ([rules for a move](refactoring-roadmap.md#3-rules-for-a-later-move)).

## 1. Core rule

Organise by **ownership first**, **responsibility second**, and **workflow cohesion where it helps**. Every file has a folder for its responsibility, and nothing is scattered at a feature root.

## 2. Where does a file go?

| The file                                                                             | Folder                 |
| ------------------------------------------------------------------------------------ | ---------------------- |
| Renders UI                                                                           | `ui/`                  |
| Needs React and is no component: a query, mutation, state or browser hook            | `hooks/`               |
| Manages communication with the server: requests, streams, query keys, `queryOptions` | `api/`                 |
| Coordinates a workflow of several operations that share guarded state                | `services/`            |
| Describes application, view or state types                                           | `models/`              |
| Validates untrusted input at run time                                                | `schemas/`             |
| Holds stable named values                                                            | `constants/`           |
| Is a cohesive, pure helper function or a short browser function                      | `utils/`               |
| Holds actual configuration                                                           | `config/`              |
| Is a test double, a helper that several tests use, or a feature-wide test            | `testing/`             |
| Tests one file                                                                       | Beside that file       |
| Fits none of these, or two of them                                                   | Ask. The owner decides |

The names in this table are the approved ones. `ui/` was called `components/` until 2 January 2027; the old name is refused. Another folder name needs the owner's approval.

## 3. Folders of a feature

A new feature is a folder `features/<name>/` with `index.ts`, `README.md` and the folders below that its files need; its routes are in `app/`. A folder exists because a real file belongs in it. One file is enough. There are no empty folders and no folders for symmetry. The root of a feature holds only `index.ts`, `README.md` and files the owner approved by name. No two files of one feature have the same name, tests not counted: the model keeps the name, and the other file says what it does (`models/command-outcome.ts`, `utils/explain-command.ts`).

Directly in `src/` stand only `proxy.ts`, `instrumentation-client.ts`, `content-security-policy.ts` and their tests.

| Folder       | May import                                                                                                                                                                                                                      | Never imports                                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ui/`        | The feature's components, hooks, models, schemas, constants, utils and query options; entities; the `index.ts` of an approved feature; contracts, `@caselens/renderer`; `shared/`                                               | A request function, `services/`, `shared/sse`                                                                            |
| `hooks/`     | Everything of the feature except components; entities; contracts, `@caselens/renderer`; `shared/`                                                                                                                               | `ui/`, `shared/ui`, `apiGet` and `apiSend`                                                                               |
| `api/`       | The feature's api, models, constants and utils, types of its schemas; entities; contracts, types of `@caselens/renderer`; `shared/api-client`, `shared/sse`; `queryOptions`, `infiniteQueryOptions` and types of TanStack Query | Hooks, components, `services/`, `shared/ui`, `shared/hooks`, and anything directly from React                            |
| `services/`  | The feature's models, constants, utils and `api/send-command.ts`; an entity's `rules.ts`; contracts; types from everywhere else. Only `create-<service>.ts` also imports request functions, query options and error readers     | React, Next.js, TanStack Query values, hooks, components, `shared/ui`, `shared/hooks`, `shared/sse`, `shared/api-client` |
| `models/`    | Contract types, other models                                                                                                                                                                                                    | React, TanStack Query, transport code, `services/`                                                                       |
| `schemas/`   | Zod, contracts, and the feature's constants, models, pure utils and other schemas                                                                                                                                               | React, React Hook Form, TanStack Query, transport code, `services/`, `shared/`                                           |
| `constants/` | Contract types, models                                                                                                                                                                                                          | React, TanStack Query, transport code, `services/`                                                                       |
| `utils/`     | The feature's models, constants and utils, types of its schemas; an entity's `rules.ts`; contracts; `shared/constants`, `shared/models`, `shared/utils`                                                                         | React, TanStack Query, transport code, `services/`                                                                       |
| `testing/`   | What the tests need                                                                                                                                                                                                             | Nothing is excluded, but production code never imports `testing/`                                                        |

| In an entity | May import                                         | Never imports                         |
| ------------ | -------------------------------------------------- | ------------------------------------- |
| A folder     | What its row above allows, inside the entity       | A feature, another entity             |
| `index.ts`   | The folders of the entity                          | A feature, another entity             |
| `rules.ts`   | `utils/`, `constants/` and `models/` of the entity | React, TanStack Query, transport code |

| In `shared/`            | May import                                                                                                                           | Never imports                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `api-client/`           | Contracts, Axios                                                                                                                     | React, TanStack Query, other shared folders |
| `sse/`                  | `shared/api-client`, types of `@caselens/renderer`                                                                                   | React, TanStack Query, other shared folders |
| `models/`, `constants/` | Contract types                                                                                                                       | React, TanStack Query, transport code       |
| `utils/`                | Contracts, other shared utils                                                                                                        | React, TanStack Query, transport code       |
| `hooks/`                | React, `shared/utils`                                                                                                                | `shared/ui`, transport code                 |
| `ui/`                   | `shared/ui`, `shared/models`, `shared/utils`; React, Next.js and the UI libraries; from `shared/api-client` only what reads an error | A request function, `shared/sse`            |

| Query client, providers, theme                  | Home                           | May import                                                                                                                                                         | Never imports                             |
| ----------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| The query client, created once, and `Providers` | `app/providers.tsx`            | React, TanStack Query; `shared/ui/theme-provider`, types of `shared/utils/theme`; the single files of `shared/api-client` that read an error, never its `index.ts` | Contracts, Axios, Zod, features, entities |
| The state of the theme                          | `shared/ui/theme-provider.tsx` | React; `shared/utils/theme`                                                                                                                                        | What the `ui/` row of `shared/` excludes  |
| The rules of the theme cookie                   | `shared/utils/theme.ts`        | What the `utils/` row above allows                                                                                                                                 | What the `utils/` row above excludes      |

- **Libraries.** Components and hooks use React and the hooks of TanStack Query; components also Next.js, Radix UI and icons. Only components and hooks use React Hook Form, and only `schemas/` uses Zod.
- **Reading an error is not a request.** A component may use `ApiError`, `isUnauthenticated`, `isRequestNotVerified` and the feature's own functions that read an error, such as `isAccessRefused` and `signInProblem`.
- **Transport code** is Axios, `shared/api-client`, `shared/sse` and the feature's `api/`.
- **An approved feature** is one of the three imports between features ([ADR 0015](../../adr/0015-frontend-layers.md)). The list only shrinks.
- **Exceptions, each for one file.** `shared/utils/schema-resolver.ts` takes types, and only types, from React Hook Form. `features/audit/utils/surface-at.ts` uses `createSurfaceStore` of `@caselens/renderer`, a package that also reaches React.

The rules that check these tables are listed in the [guide](../../frontend-architecture.md#what-enforces-what). `config/` has no rule, because no slice has such a folder yet; the first one brings its rule.

### `ui/`

One main exported component per file. Small private subcomponents may stay in the file. Split by responsibility, reuse, testability and reason to change, not by line count.

### `hooks/`

Query hooks (`use-session-actions.ts`), mutation hooks (`use-role-change.ts`), hooks for local state and interaction, subscriptions and browser features that need the React lifecycle. A meaningful hook has its own file. Don't create a file that only forwards a call. Splitting a large hook keeps what it returns.

**Loading data.** A component calls `useQuery` or `useInfiniteQuery` with the options from `api/`, and sets `enabled` there where it needs it: `useQuery({ ...casesQuery(assignee), enabled })`. A query hook exists only if it adds behaviour, such as polling (`useApprovals`, `useSessionActions`), a combination of queries or a derived value (`useWaitingCount`). An entity exports its options, not a hook around them. Mutations keep their hooks.

### `api/`

- A **request function** calls the server through `shared/api-client`.
- **Query keys and `queryOptions`** stand with the request they describe.
- A **connection** that is managed without React belongs here too, also when the transport is passed in. The session stream is the example. In `workspace`, `send-command.ts`, `session-stream.ts`, `run-events.ts` and `surface-origin.ts`, and in `approvals`, `send-decision.ts` import no request function, no stream function and no `index.ts` of a feature or entity; types are allowed.
- A component uses the options directly; a **hook** that adds behaviour to them is in `hooks/`.
- No second wrapper around the same endpoint without a reason.

### `services/`

A workflow of several operations that share guarded state, without React. Allowed only where the [engineering standard](engineering-standard.md#5-functions-and-classes) asks for a service. `workspace/services/workspace-command-service.ts` is the example.

- The service gets its requests, its error readers and its clock or ids through its constructor.
- The factory `create-<service>.ts` stands beside it and connects it to the real requests. A hook calls the factory; components and `api/` never import a service.
- No service around one function.
- Entities have none.

### `models/`

Application types, UI models, derived representations and local state shapes. Wire shapes come from `@caselens/contracts` and are not copied. A type with one consumer stays in that consumer's file. A type that a second file uses for state or a result stands in `models/`. The return type of a hook stays with the hook.

### `schemas/`

Runtime validation for forms, untrusted input and parsing boundaries. A plain type needs no schema.

- **A form** has one schema. It holds every rule of the form with its message, and gives what the form sends. No component or helper repeats a rule. A test checks each rule at its limit, with the exact message.
- **The connection** is `schemaResolver(Schema)` of `shared/utils/schema-resolver.ts`. The package `@hookform/resolvers` is not used.
- **A wrong field** gets `aria-invalid`, the description of its message and the focus.
- Zod and React Hook Form have the same exact version wherever they stand ([ADR 0009](../../adr/0009-frontend-stack.md)). `react-hook-form/devtools` is refused, because it shows typed values, passwords included.

### `constants/`

Stable values of the feature. No functions, no mutable state. A constant with one consumer stays in that file. Never copy a constant from contracts or the catalog; derive its type instead. A file with only fixed values or lookup tables goes here. A file that also has a function stays in `utils/`, and is not split only because it has both.

### `utils/`

Cohesive, pure helper functions with a name that says what they do, such as `decline-problem.ts` or `reading-order.ts`. Short browser functions are allowed too, such as `leave-page.ts`. No connection, timer, stored state or request flow, and no generic `helpers.ts`, `common.ts` or `misc.ts`. `utils/` is not the default for a file that fits nowhere else.

### `config/`

Only actual configuration. Not another name for constants or helpers.

### `testing/`

Only test doubles, helpers that several tests use and feature-wide tests, such as a test of a whole screen. A normal test stays beside its file.

## 4. Vertical slices

A capability folder groups one cohesive workflow of a large feature and holds the responsibility folders it needs. The owner approves the tree. A feature never sorts the same files by both schemes. Code that two capabilities use stands in the feature's own responsibility folders.

Depth: at most four folders inside `src/`, route groups not counted. `features/workspace/<capability>/ui/` is the deepest a capability can go.

## 5. Entities

`entities/{case,person,policy,session}` follow the same folder rules. `index.ts`, `README.md` and, for `session`, `rules.ts` stay at the root. An entity represents a concept that several features use, not a screen. It imports no feature and no other entity. Reach it only through its public entries.

## 6. Shared code

The possible folders are `api-client/`, `config/`, `constants/`, `hooks/`, `models/`, `sse/`, `ui/` and `utils/`, each only for real files. The query client and `Providers` are in `app/providers.tsx`, the state of the theme in `shared/ui/theme-provider.tsx`, and the rules of its cookie in `shared/utils/theme.ts`. `shared/` imports no feature, entity or `app/` code. Code moves to `shared/` for a real second consumer and a shared owner, not because it is pure.

## 7. Shared UI

`shared/ui/` may use `atoms/`, `molecules/` and `organisms/` where that helps to find a component, and may stay flat where that is clearer. A component never moves only to match these terms. Business UI stays in its feature.

## 8. Naming

| Item                 | Rule                                                     | Example                                                   |
| -------------------- | -------------------------------------------------------- | --------------------------------------------------------- |
| Folder and file      | kebab-case                                               | `reading-order.ts`                                        |
| Component            | kebab-case file, PascalCase export                       | `approval-card.tsx`, `ApprovalCard`                       |
| Hook                 | `use-` file, camelCase export                            | `use-session-actions.ts`, `useSessionActions`             |
| File in `api/`       | The resource or capability                               | `api/session.ts`                                          |
| Model, schema, util  | What it describes, checks or does                        | `models/pending-request.ts`                               |
| Service              | `-service` file, PascalCase class                        | `workspace-command-service.ts`, `WorkspaceCommandService` |
| Factory of a service | `create-` file, camelCase export                         | `create-workspace-command-service.ts`                     |
| Test                 | Beside the file, `.test.ts` or `.test.tsx`               | `decline-problem.test.ts`                                 |
| Type                 | PascalCase, no `I` prefix and no redundant `Type` suffix | `PendingRequest`                                          |
| Dynamic segment      | `[camelCase]`                                            | `[caseId]`                                                |

The folder shows the role, so a file name has no role suffix. A suffix needs a reason. Fixed constants keep the casing the repository uses. Avoid catch-all files such as `helpers.ts`, `common.ts`, `misc.ts`, `types.ts` and `constants.ts` that mix responsibilities.

## 9. TypeScript and contracts

- Strict settings, no `any`. Untrusted data is `unknown` until it is narrowed or parsed.
- Wire types are the inferred types of `@caselens/contracts`.
- Type-only imports where only a type is used.
- No interface around a single implementation or a function used once. An interface for the dependencies of a workflow is allowed, because its tests pass another implementation.
- A named object shape, props included, is an `interface`. A union is a `type`. Small props may stay inline.

## 10. Next.js

Read `apps/web/node_modules/next/dist/docs/` before changing `app/`.

- Routes, layouts, metadata and boundaries are in `app/`; the implementation is in `features/`.
- Server Components are the default. `'use client'` goes on the smallest component that needs it. `useQuery` and query hooks run only inside a client boundary.
- A Server Component or root layout never pulls in a client-only module by accident. The root layout never reaches Axios, Zod or contracts.
- Structural work keeps routes, caching, the proxy, session handling and metadata as they are. It adds no Server Action, route handler or server data fetching.

## 11. State and data

| State                            | Owner                                                |
| -------------------------------- | ---------------------------------------------------- |
| Server data                      | TanStack Query                                       |
| Query and mutation hooks         | `hooks/` of the feature or entity                    |
| Requests, keys and options       | `api/` of the feature or entity                      |
| Filters, tabs and steps to share | The address                                          |
| Short-lived UI state             | The component or a focused hook                      |
| Live session and renderer state  | `shared/sse` and the renderer's sequencer, as today  |
| Client state for the whole app   | No global store without a concrete case and approval |

No fetching in `useEffect`. Effects synchronise with something outside React. Memoize only for a measured cost or where identity matters.

## 12. Imports

- `@/` for everything that leaves the feature, entity or shared folder; relative inside it, one level up at most; never `../../`.
- A capability folder makes paths deeper. Where a relative import would need two levels, use `@/`.
- A feature is reached through its `index.ts`, an entity through `index.ts` or `rules.ts`. No other barrels.
- Imports between features are a list that only gets shorter.

## 13. UI and accessibility

Shared UI owns visual and accessibility mechanics, not CaseLens words or rules. Use semantic HTML, accessible names, keyboard operation and visible focus. Never tell a status by colour alone. Structural work changes no design and no wording.

## 14. Tests

- Keep every assertion and its intent. Don't delete or split a large test to make it shorter.
- Test requests, query keys, query hooks, helpers and critical workflows at the level that fits each.
- Keep the safety cases: idempotency, double submission, conflicts, retries, uncertain outcomes, server refusals and typed reasons.
- When a file moves, its test moves with it, and so does every rule and repository test that protects it ([rules for a move](refactoring-roadmap.md#3-rules-for-a-later-move)).

### Stories

A story, `<component>.stories.tsx`, shows one component in its states, in Storybook.

- It stands beside its component, in `shared/ui/` or in `ui/` of a slice, never at the root of a slice. Stories of catalog components and the Foundations page are in `apps/web/.storybook/stories/`.
- Every component in `shared/ui/` and every catalog component has a story. Others get one where a state is hard to reach in the app.
- It follows the rules of a test file and imports only its own feature, entities and `shared/`. Production code never imports a story, `.storybook/` or a Storybook package.
- Its data is invented, with `.example` addresses. It never calls the API, reads a cookie or needs a session: data of a query goes into a query client by hand.
- It uses only classes that the product already has, and inline styles for the rest: Tailwind also reads the stories, so a new class would reach the product's style sheet.
- No component changes only to make a story possible.

## 15. When to create a file

Create a file for its own responsibility or reason to change, for several consumers, for useful independent tests, where mixed responsibilities make a module hard to understand, or to isolate a runtime boundary. Keep a small private helper or type beside its only consumer. Don't create a file that only re-exports or forwards. What one file may be responsible for is in the [engineering standard](engineering-standard.md).
