# Web folder and coding standard

**The owner's current prompt comes first,** also before this standard: [root rule](../../../CLAUDE.md#the-owners-prompt-comes-first).

**Status:** Approved by the owner, 28 December 2026. Since 2 January 2027 the structure of `features/approvals` is the standard ([ADR 0016](../../adr/0016-web-responsibility-folders.md), last amendment). This document is the one place for these rules; others point here.

**Who follows it today:**

| Code                                                       | Rules                                                                                                                                                                 |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/approvals`, the reference, and every new feature | This whole document                                                                                                                                                   |
| Every other feature, the entities, `shared/` and `app/`    | This document with the differences in [section 16](#16-folders-that-wait-for-their-turn), until their turn in the [roadmap](refactoring-roadmap.md#5-what-comes-next) |

A file moves only with the owner's approval ([rules for a move](refactoring-roadmap.md#3-rules-for-a-later-move)).

## 1. Core rule

Organise by **ownership first**, **responsibility second**, and **workflow cohesion where it helps**. Every file has a folder for its responsibility, and nothing is scattered at a feature root.

The eight rules below hold everywhere in a feature. Each example is real code of `approvals`.

1. **Data flows in one direction:** API → mapper → repository → hook → component. Every feature with data from the server has `api/`, `repositories/` and `hooks/`; `mappers/` only where the shape really changes. A feature without data from the server, such as `home`, needs none of them.
   _Example:_ `approvalsApi.getApprovals` → `mapApprovalsPage` → `approvalsRepository.getApprovals` → `useApprovalsQuery` → `RequestList`.
2. **A mutation sets `retry`, `networkMode` and `gcTime` on purpose,** and a test protects each choice.
   _Example:_ a decision (`useSubmitDecisionMutation`) has `retry: false`, so it is never sent again automatically; `networkMode: 'always'`, because TanStack Query would otherwise hold it while offline and send it later; and `gcTime: 0` with a `reset()` when it is finished, so that no typed reason stays in the cache.
3. **A feature has its own model where the server's shape is hard to use.** It has clear names, holds only what the feature uses, and nests only values that are missing together. Dates stay ISO strings, because TanStack Query compares the data of each poll and `Date` objects would count as changed.
   _Example:_ `ApprovalRequest`, a plain `Readonly<{ … }>` type, whose `approval` is one object or `null`.
4. **One component per file,** without exception: a `function` with a named export, a named interface `<Component>Props` and `Readonly<Props>`. Stories and tests may have small helpers.
   _Example:_ `export function CaseLink({ approvalRequest }: Readonly<CaseLinkProps>)`.
5. **Few files in `utils/`, `models/` and `constants/`.** Functions of one topic are together. Split a file when it has two topics that change for different reasons.
   _Example:_ `utils/decision.ts` has the rules of a decision first, then its labels and sentences; `utils/queue.ts` has the order, the count and the tabs.
6. **Code reads from top to bottom.** Full words; the same name for the same thing in every layer; early returns; no nested ternaries, clever one-line expressions or long chains; one job per function. No function that only wraps one expression and is used once.
   _Example:_ an `ApprovalRequest` is called `approvalRequest` in the repository, the hooks, `utils/` and every component.
7. **No comments** in production code, tests and stories of `apps/web`: no `//`, `/* */`, JSDoc or JSX comment, and so no comment that turns a rule off. `'use client'` is no comment. A trap is protected by a test and named in the README of its folder.
   _Example:_ the list "Traps" in the [README of `approvals`](../../../apps/web/src/features/approvals/README.md#traps).
8. **A refactoring has an order:** missing tests first, then the data layer, rules, components and names. Compare HTML, focus and requests before and after. The owner reads the code before the commit.
   _Example:_ `approval-queue.test.tsx` tests through the screen and the network, so its inputs and expected values stayed the same.

## 2. Where does a file go?

| The file                                                                                    | Folder                 |
| ------------------------------------------------------------------------------------------- | ---------------------- |
| Renders UI                                                                                  | `ui/`                  |
| Needs React and is no component: a query, mutation, state or browser hook                   | `hooks/`               |
| Sends HTTP requests                                                                         | `api/`                 |
| Turns the server's data into the feature's model, or an error into an outcome               | `mappers/`             |
| Joins requests and mappers, and holds the steps of one operation with the server            | `repositories/`        |
| Coordinates a process with several steps and decisions whose operations share guarded state | `services/`            |
| Describes application, view or state types                                                  | `models/`              |
| Validates untrusted input at run time                                                       | `schemas/`             |
| Holds stable named values                                                                   | `constants/`           |
| Is a cohesive, pure helper function or a short browser function                             | `utils/`               |
| Holds actual configuration                                                                  | `config/`              |
| Is a test double, a helper that several tests use, or a feature-wide test                   | `testing/`             |
| Tests one file                                                                              | Beside that file       |
| Fits none of these, or two of them                                                          | Ask. The owner decides |

The names in this table are the approved ones. `ui/` was called `components/` until 2 January 2027; the old name is refused. Another folder name needs the owner's approval.

**Not decided yet:** where a connection that stays open stands, such as the session stream of `workspace`. It is no HTTP request. Until the turn of `auth` and `workspace` it stays in `api/`.

## 3. Folders of a feature

A new feature is a folder `features/<name>/` with `index.ts`, `README.md` and the folders below that its files need; its routes are in `app/`. A folder exists because a real file belongs in it. One file is enough. There are no empty folders and no folders for symmetry. The root of a feature holds only `index.ts`, `README.md` and files the owner approved by name. No two files of one feature have the same name, tests not counted: the model keeps the name, and the other file says what it does (`models/command-outcome.ts`, `utils/explain-command.ts`).

Directly in `src/` stand only `proxy.ts`, `instrumentation-client.ts`, `content-security-policy.ts` and their tests.

| Folder          | May import                                                                                                                                                                                                                  | Never imports                                                                                                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `ui/`           | The feature's components, hooks, models, schemas, constants and utils; entities; the `index.ts` of an approved feature; contracts, `@caselens/renderer`; `shared/`                                                          | `api/`, `mappers/`, `repositories/`, `services/`, TanStack Query, `shared/sse`                                    |
| `hooks/`        | The feature's repositories, services, other hooks, models, schemas, constants and utils; entities; contracts, `@caselens/renderer`; TanStack Query; `shared/`                                                               | `ui/`, `api/`, `mappers/`, `shared/ui`, `httpClient`                                                              |
| `repositories/` | The feature's api, mappers, models, constants and utils; contracts                                                                                                                                                          | React, TanStack Query, Axios, hooks, components, `shared/ui`, `shared/hooks`, `shared/sse`, `httpClient`          |
| `mappers/`      | Other mappers, models, constants and utils of the feature; contracts; what reads an error from `shared/api`; `shared/utils`                                                                                                 | `api/`, `repositories/`, and everything that `repositories/` never imports                                        |
| `api/`          | Contracts; `shared/api`                                                                                                                                                                                                     | React, TanStack Query, hooks, components, `mappers/`, `repositories/`, `services/`, `shared/ui`, `shared/hooks`   |
| `services/`     | The feature's models, constants, utils and `api/send-command.ts`; an entity's `rules.ts`; contracts; types from everywhere else. Only `create-<service>.ts` also imports request functions, query options and error readers | React, Next.js, TanStack Query values, hooks, components, `shared/ui`, `shared/hooks`, `shared/sse`, `shared/api` |
| `models/`       | Contract types, other models                                                                                                                                                                                                | React, TanStack Query, transport code, `services/`                                                                |
| `schemas/`      | Zod, contracts, and the feature's constants, models, pure utils and other schemas                                                                                                                                           | React, React Hook Form, TanStack Query, transport code, `services/`, `shared/`                                    |
| `constants/`    | Contract types, models                                                                                                                                                                                                      | React, TanStack Query, transport code, `services/`                                                                |
| `utils/`        | The feature's models, constants and utils, types of its schemas; an entity's `rules.ts`; contracts; `shared/constants`, `shared/models`, `shared/utils`, `shared/api/error-checks.ts`                                       | React, TanStack Query, transport code, `services/`                                                                |
| `testing/`      | What the tests need                                                                                                                                                                                                         | Nothing is excluded, but production code never imports `testing/`                                                 |

| In an entity | May import                                         | Never imports                         |
| ------------ | -------------------------------------------------- | ------------------------------------- |
| A folder     | What its row above allows, inside the entity       | A feature, another entity             |
| `index.ts`   | The folders of the entity                          | A feature, another entity             |
| `rules.ts`   | `utils/`, `constants/` and `models/` of the entity | React, TanStack Query, transport code |

| In `shared/`            | May import                                                                                                                    | Never imports                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `api/`                  | Contracts, Axios; `error-checks.ts` nothing                                                                                   | React, TanStack Query, other shared folders |
| `sse/`                  | `shared/api`, types of `@caselens/renderer`                                                                                   | React, TanStack Query, other shared folders |
| `models/`, `constants/` | Contract types                                                                                                                | React, TanStack Query, transport code       |
| `utils/`                | Contracts, other shared utils                                                                                                 | React, TanStack Query, transport code       |
| `hooks/`                | React, `shared/utils`                                                                                                         | `shared/ui`, transport code                 |
| `ui/`                   | `shared/ui`, `shared/models`, `shared/utils`; React, Next.js and the UI libraries; from `shared/api` only what reads an error | A request function, `shared/sse`            |

| Query client, providers, theme                  | Home                           | May import                                                                                                                                     | Never imports                             |
| ----------------------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| The query client, created once, and `Providers` | `app/providers.tsx`            | React, TanStack Query; `shared/ui/theme-provider`, types of `shared/utils/theme`; `shared/api/error-checks.ts`, never the `index.ts` beside it | Contracts, Axios, Zod, features, entities |
| The state of the theme                          | `shared/ui/theme-provider.tsx` | React; `shared/utils/theme`                                                                                                                    | What the `ui/` row of `shared/` excludes  |
| The rules of the theme cookie                   | `shared/utils/theme.ts`        | What the `utils/` row above allows                                                                                                             | What the `utils/` row above excludes      |

- **The server's shape stays in the data layer.** Only `api/`, `mappers/`, `repositories/` and `testing/` know types such as `ApprovalItem` and `ActionRecord`. Simple contract types, such as `Role` and `ApprovalStatus`, may be used everywhere.
- **Libraries.** Components and hooks use React; only hooks use TanStack Query; components also use Next.js, Radix UI and icons. Only components and hooks use React Hook Form, and only `schemas/` uses Zod.
- **Reading an error is not a request.** A component may use `ApiError`, `isUnauthenticated`, `isRequestNotVerified` and the feature's own functions that read an error, such as `isAccessRefused` in `utils/`. A mapper turns an error into an outcome with a `switch` over `classifyApiError(error).kind`, as `mapErrorToOutcome` does.
- **Transport code** is Axios, `shared/api` without `error-checks.ts`, `shared/sse` and the feature's `api/`. Only `shared/api` imports Axios; the others send with `httpClient`.
- **An approved feature** is one of the three imports between features ([ADR 0015](../../adr/0015-frontend-layers.md)). The list only shrinks.
- **Exceptions, each for one file.** `shared/utils/schema-resolver.ts` takes types, and only types, from React Hook Form. `features/audit/utils/surface-at.ts` uses `createSurfaceStore` of `@caselens/renderer`, a package that also reaches React.

The rules that check these tables are listed in the [guide](../../frontend-architecture.md#what-enforces-what). `config/` has no rule, because no slice has such a folder yet; the first one brings its rule.

### `ui/`

One component per file ([rule 4](#1-core-rule)). A component contains markup and event handlers; a calculation comes from a hook or from `utils/`. Split by responsibility, reuse, testability and reason to change, not by line count.

- **Handlers** in a component are called `handle…` (`handleConfirm`), and the props for them `on…` (`onConfirm`).

### `hooks/`

Everything of TanStack Query, hooks for local state and interaction, subscriptions and browser features that need the React lifecycle. Each hook has its own file. Splitting a large hook keeps what it returns.

- **Every query and every mutation is a custom hook,** named `use…Query` or `use…Mutation`. A component never calls `useQuery`, `useInfiniteQuery` or `useMutation`.
- **The query keys, a `queryOptions` function and the hook are in one file,** such as `use-approvals-query.ts`. Its `queryFn` calls the repository.
- **One query, one cache entry.** Behaviour that only one consumer needs is an option of the hook: `useApprovalsQueue` polls, `useWaitingCount` doesn't, and both use `useApprovalsQuery`.
- A hook with state of the page (`useApprovalDecision`) uses the query or mutation hook and holds no step of the operation.

### `api/`

Only HTTP requests, as one object named after the feature, such as `approvalsApi`. Each method builds the address, encodes ids and names the contract schema that checks the answer. No TanStack Query, no mapping, no reading of errors, no workflow. No second method for the same endpoint without a reason.

### `mappers/`

Pure functions `map…To…` from the server's shape to the feature's model (`mapApprovalItemToRequest`), or from an error or a stored record to an outcome (`mapErrorToOutcome`).

- Only where the shape really changes. No mapper that only copies fields.
- A value that depends only on the stored record is calculated here, once. What depends on the signed-in person or the time is a rule in `utils/`, such as `getDecisionStanding`.
- No sentence for the screen: a mapper gives an outcome, and `utils/` puts it into words.

### `repositories/`

One object, such as `approvalsRepository`. It joins requests and mappers and returns models. It also holds the steps of one operation without state between two calls: `submitDecision` sends once, and after a `409` reads the actions and the case again. No React, no TanStack Query. Only hooks use it.

### `services/`

Only for a real process with several steps and decisions, whose operations share guarded state, without React. The [engineering standard](engineering-standard.md#5-functions-and-classes) says when. `WorkspaceCommandService` is the example; it has today's structure. A service may use a repository (owner, 2 January 2027); the rule for it comes with the turn of `workspace`, and until then `web-layered-repository-importers` lets only hooks import one.

- The service gets its requests, its error readers and its clock or ids through its constructor.
- The factory `create-<service>.ts` stands beside it and connects it to the real requests. A hook calls the factory; components and `api/` never import a service.
- No service around one function.
- Entities have none.

### `models/`

The feature's own model ([rule 3](#1-core-rule)), view types and local state shapes. Wire shapes come from `@caselens/contracts` and are not copied: a model has another shape, or the contract type is used. A type with one consumer stays in that consumer's file. A type that a second file uses for state or a result stands in `models/`. The return type of a hook stays with the hook.

### `schemas/`

Runtime validation for forms, untrusted input and parsing boundaries. A plain type needs no schema.

- **A form** has one schema. It holds every rule of the form with its message, and gives what the form sends. No component or helper repeats a rule. A test checks each rule at its limit, with the exact message.
- **The connection** is `schemaResolver(Schema)` of `shared/utils/schema-resolver.ts`. The package `@hookform/resolvers` is not used.
- **A wrong field** gets `aria-invalid`, the description of its message and the focus.
- Zod and React Hook Form have the same exact version wherever they stand ([ADR 0009](../../adr/0009-frontend-stack.md)). `react-hook-form/devtools` is refused, because it shows typed values, passwords included.

### `constants/`

Stable values of the feature. No functions, no mutable state. A constant with one consumer stays in that file. Never copy a constant from contracts or the catalog; derive its type instead. Tables of words go here, such as `decision-words.ts`. A table that needs a word of `shared/` stays beside its function in `utils/`, because `constants/` imports nothing from `shared/`.

### `utils/`

Cohesive, pure functions, one file for each topic, with the topic as its name: `approval-policy.ts`, `decision.ts`, `queue.ts`. Each is a `function` declaration. Short browser functions are allowed too, such as `leave-page.ts`. No connection, timer, stored state or request flow, and no generic `helpers.ts`, `common.ts` or `misc.ts`. `utils/` is not the default for a file that fits nowhere else.

### `config/`

Only actual configuration. Not another name for constants or helpers.

### `testing/`

Only test doubles, helpers that several tests use and feature-wide tests, such as a test of a whole screen. A normal test stays beside its file. A builder makes the server's shape, and the model comes from it through the real mapper, as `createApprovalItem` and `createApprovalRequest` do.

## 4. Vertical slices

A capability folder groups one cohesive workflow of a large feature and holds the responsibility folders it needs. The owner approves the tree. A feature never sorts the same files by both schemes. Code that two capabilities use stands in the feature's own responsibility folders.

Depth: at most four folders inside `src/`, route groups not counted. `features/workspace/<capability>/ui/` is the deepest a capability can go.

## 5. Entities

`entities/{case,person,policy,session}` follow the same folder rules. `index.ts`, `README.md` and, for `session`, `rules.ts` stay at the root. An entity represents a concept that several features use, not a screen. It imports no feature and no other entity. Reach it only through its public entries.

## 6. Shared code

The possible folders are `api/`, `config/`, `constants/`, `hooks/`, `models/`, `sse/`, `ui/` and `utils/`, each only for real files. The query client and `Providers` are in `app/providers.tsx`, the state of the theme in `shared/ui/theme-provider.tsx`, and the rules of its cookie in `shared/utils/theme.ts`. `shared/` imports no feature, entity or `app/` code. Code moves to `shared/` for a real second consumer and a shared owner, not because it is pure.

## 7. Shared UI

`shared/ui/` may use `atoms/`, `molecules/` and `organisms/` where that helps to find a component, and may stay flat where that is clearer. A component never moves only to match these terms. Business UI stays in its feature.

## 8. Naming

| Item                      | Rule                                                                                 | Example                                                   |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Folder and file           | kebab-case                                                                           | `reading-order.ts`                                        |
| Component                 | kebab-case file, PascalCase export                                                   | `approval-card.tsx`, `ApprovalCard`                       |
| Hook                      | `use-` file, camelCase export; `-query` or `-mutation` at the end for TanStack Query | `use-approvals-query.ts`, `useApprovalsQuery`             |
| Object in `api/`          | `-api` file, camelCase export                                                        | `approvals-api.ts`, `approvalsApi`                        |
| Object in `repositories/` | `-repository` file, camelCase export                                                 | `approvals-repository.ts`, `approvalsRepository`          |
| Mapper                    | `-mapper` file, functions `map…`                                                     | `approval-request-mapper.ts`, `mapApprovalItemToRequest`  |
| Model, schema, util       | What it describes, checks or is about                                                | `models/approval-request.ts`                              |
| Service                   | `-service` file, PascalCase class                                                    | `workspace-command-service.ts`, `WorkspaceCommandService` |
| Factory of a service      | `create-` file, camelCase export                                                     | `create-workspace-command-service.ts`                     |
| Test                      | Beside the file, `.test.ts` or `.test.tsx`                                           | `decline-problem.test.ts`                                 |
| Type                      | PascalCase, no `I` prefix and no redundant `Type` suffix                             | `PendingRequest`                                          |
| Dynamic segment           | `[camelCase]`                                                                        | `[caseId]`                                                |

Apart from the suffixes in this table, the folder shows the role and a file name has no role suffix. Another suffix needs a reason. Fixed constants keep the casing the repository uses. Avoid catch-all files such as `helpers.ts`, `common.ts`, `misc.ts`, `types.ts` and `constants.ts` that mix responsibilities.

## 9. TypeScript and contracts

- Strict settings, no `any`. Untrusted data is `unknown` until it is narrowed or parsed.
- Wire types are the inferred types of `@caselens/contracts`.
- Type-only imports where only a type is used.
- No interface around a single implementation or a function used once. An interface for the dependencies of a workflow is allowed, because its tests pass another implementation.
- **Props** are always a named `interface <Component>Props`, never an inline type, and read-only at the component: `Readonly<Props>`.
- **Every other object shape** is a `type X = Readonly<{ … }>`, and a union is a `type`. No `readonly` before a single property. Arrays and sets inside are read-only: `readonly QueueRow[]`, `ReadonlySet<string>`.
- No rule is turned off for a file. An error in the editor is fixed in the code.

## 10. Next.js

Read `apps/web/node_modules/next/dist/docs/` before changing `app/`.

- Routes, layouts, metadata and boundaries are in `app/`; the implementation is in `features/`.
- Server Components are the default. `'use client'` goes on the smallest component that needs it. Query hooks run only inside a client boundary.
- A Server Component or root layout never pulls in a client-only module by accident. The root layout never reaches Axios, Zod or contracts.
- Structural work keeps routes, caching, the proxy, session handling and metadata as they are. It adds no Server Action, route handler or server data fetching.

## 11. State and data

| State                            | Owner                                                |
| -------------------------------- | ---------------------------------------------------- |
| Server data                      | TanStack Query                                       |
| Query keys, options and hooks    | `hooks/` of the feature or entity                    |
| Requests                         | `api/` of the feature or entity                      |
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
- Test requests, mappers, repositories, query hooks, helpers and critical workflows at the level that fits each.
- When files are merged, their tests are merged too. No case and no expected value is lost.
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

Create a file for a component, a hook, its own responsibility or reason to change, for several consumers, for useful independent tests, where mixed responsibilities make a module hard to understand, or to isolate a runtime boundary. Keep a small private function or type beside its only consumer. Don't create a file that only re-exports. The layers of [rule 1](#1-core-rule) exist also where a method of the repository has one line. What one file may be responsible for is in the [engineering standard](engineering-standard.md).

## 16. Folders that wait for their turn

Until its turn in the [roadmap](refactoring-roadmap.md#5-what-comes-next), a folder keeps its old structure, **and new code in it follows the old one,** so that no folder has two structures. Only these points differ from the sections above:

- **Loading data.** `api/` holds the request functions, the query keys and the `queryOptions`. A component calls `useQuery` or `useInfiniteQuery` with these options, and a query hook exists where it adds behaviour, such as polling (`useSessionActions`). Mutations have their hooks. An entity exports its options; `usePoliciesQuery` and `useSignedInPersonQuery` exist for `approvals`.
- **No `mappers/` and no `repositories/`;** the check of the folder names refuses them. A function in `api/` reads an error, such as `command-error.ts`. An operation of several steps is a function in `api/` that gets its requests as arguments, such as `sendCommand`.
- **A connection** that is managed without React is in `api/`. In `workspace`, `send-command.ts`, `session-stream.ts`, `run-events.ts` and `surface-origin.ts` import no request function, no stream function and no `index.ts` of a feature or entity; types are allowed.
- **Style.** Small private components may stay in the file of their only consumer, and small props may stay inline. Comments say only what the code can't. File names and the number of files in `utils/`, `models/` and `constants/` stay as they are.

| Folder   | May also import                                                                                                                                                                                 | Never imports                                                                                 |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `ui/`    | The files of `api/` that hold query options or read an error; the hooks of TanStack Query                                                                                                       | A request function, `services/`, `shared/sse`                                                 |
| `hooks/` | `api/`                                                                                                                                                                                          | `ui/`, `shared/ui`, `httpClient`                                                              |
| `api/`   | The feature's api, models, constants and utils, types of its schemas; entities; types of `@caselens/renderer`; `shared/sse`; `queryOptions`, `infiniteQueryOptions` and types of TanStack Query | Hooks, components, `services/`, `shared/ui`, `shared/hooks`, and anything directly from React |

**At its turn,** or with its first file if it is new, a folder gets one entry in `packages/config/eslint/web-layered-slices.json`: its path and the contract types that only its data layer may know. `pnpm check:boundaries`, `pnpm lint` and the repository tests read this list. The old exceptions that name the folder go in the same change ([roadmap](refactoring-roadmap.md#protection-that-would-disappear-without-a-report)).
