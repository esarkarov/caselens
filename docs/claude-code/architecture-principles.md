# Architecture principles

The depth behind the short lines in the root [`CLAUDE.md`](../../CLAUDE.md). Who wins when sources disagree is in [documentation governance](documentation-governance.md). Folder rules and enforced boundaries stay with their own documents; this one is about judgement.

## Engineering principles

| Principle                                 | In practice                                                                                          |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Simplicity over unnecessary abstraction   | Start with the direct code. Add a layer when a second consumer or a boundary needs it                |
| Separation of concerns                    | Transport, business rules, queries and rendering change for different reasons and sit apart          |
| High cohesion, controlled coupling        | What changes together lives together. Cross a feature only through its public entry                  |
| Explicit dependency direction             | Imports point one way. A cycle means a responsibility is in the wrong place                          |
| Feature-oriented organization             | Group by product behaviour before technical kind                                                     |
| Vertical slices where they help           | Use them when a feature can then change on its own; a shared concern is not forced into a slice      |
| Strong TypeScript typing                  | The compiler should reject the invalid state                                                         |
| Explicit contracts                        | What crosses a process or package boundary has a named, exported shape                               |
| Reuse only when justified                 | Two real consumers with the same reason to change. Similar-looking code is not enough                |
| Composition over inheritance              | Combine functions, components and ports. Subclass where a library requires it, and for `Error` types |
| Dependency injection where it helps       | Pass a port where a test or a second implementation needs it. No container                           |
| Testability and maintainability           | If a rule is hard to test, its dependencies are usually wrong                                        |
| Security by design                        | Decide who may do something, and what input is trusted, before writing it                            |
| Performance based on measurement          | Measure, change one thing, measure again                                                             |
| Consistency without rigid standardization | Follow the neighbouring code. Frontend, backend and packages may differ where their runtime does     |

## Architecture by area

CaseLens is a modular monolith: one web app, one API and one database. No single folder structure applies to all of it.

### Frontend

`apps/web` renders shells on the server and loads data in the browser. Features own their screens and queries; `shared` holds what two features need. Query data, live run state and local UI state are three different things with three owners. Inside a feature, every file has a folder for its responsibility; that is the approved target, and the roadmap names the [finished slices](../architecture/frontend/refactoring-roadmap.md#finished-slices). Rules: [web architecture](../architecture/frontend/README.md), [frontend guide](../frontend-architecture.md), [ADR 0009](../adr/0009-frontend-stack.md).

### Backend

`apps/api` is organized as vertical slices under `features/`, with cross-cutting code under `platform/`. A route holds HTTP, a service holds the rule and the transaction, a repository holds queries. Instances are wired in `apps/api/src/runtime.ts` and `apps/api/src/app.ts`, so a test can replace a port. Rules: [`apps/api/CLAUDE.md`](../../apps/api/CLAUDE.md).

### Shared packages

A package exists for a boundary: a vendor it isolates, a contract two applications share, or code that must not depend on either. It exports source through a public entry. The graph is in [ADR 0002](../adr/0002-package-boundaries.md), and `pnpm check:boundaries` judges it. Code used by one application stays in that application.

### Domain logic

A business rule has one home that can enforce it, usually a service, backed by a database constraint where one can express it. States and transitions are explicit types. A port is introduced where the domain must not know the implementation, such as the agent runner or the data the agent may see.

### Persistence

Drizzle and SQL live in `packages/db`; queries live in the repository of the slice that needs them and filter by organization. Migrations are generated, committed and then never edited; they roll forward ([runbook](../runbook.md)). A write that must stay consistent with another happens in the same transaction.

### API contracts

Request and response shapes are Zod schemas in `packages/contracts`, and types are inferred from them. Both sides validate at runtime. Changing what the Gate A packages export needs the owner's approval first.

### Generative UI and agent

The model investigates through read-only tools and proposes a surface made of catalog components; it never emits markup. The server validates that output, and the browser validates it again before rendering. A person approves, and the server executes; approvals and actions are not built yet. Model output, tool results and customer text are untrusted. Records: [ADR 0008](../adr/0008-generative-ui-runtime.md), [ADR 0010](../adr/0010-agent-integration.md), [threat model](../threat-model.md).

## TypeScript

The compiler presets are in `packages/config/tsconfig`. The `typescript-best-practices` skill has the workflow.

| Standard                    | Meaning here                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| Strict type safety          | The strict presets stay as they are                                                            |
| No unnecessary `any`        | An exception states why                                                                        |
| `unknown` for the untrusted | Input from a network, a model, a file or `catch` starts as `unknown`                           |
| Inference where it fits     | Annotate what is exported; let local values infer                                              |
| Explicit public API types   | A reader of a package entry sees its shapes without tracing implementations                    |
| Discriminated unions        | One tag per state, handled exhaustively                                                        |
| Narrowing and validation    | Narrow by checking; parse with a schema when the shape matters                                 |
| Runtime validation          | At every external boundary: requests, responses, events, environment, model and tool arguments |
| Few type assertions         | An assertion hides a question the types or a schema should answer                              |
| No duplicated types         | Derive from the schema or the source type                                                      |
| Type-only imports           | `import type` and `export type`                                                                |
| Error handling              | Throw errors that carry their cause; translate them once, at the boundary                      |
| Async and promises          | Await or hand off every promise; cancel with `AbortSignal`; run independent work together      |
| Constants and configuration | Next to their use; configuration is injected, and the environment is read only where allowed   |
| No meaningless abstraction  | No wrapper, alias or generic that removes no duplication and states no intent                  |

## Where code belongs

Decide by who uses it and why it changes. Every abstraction needs a clear responsibility and a consumer that exists today.

| Kind                | Where                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Feature-specific    | In that feature, in the application that needs it                                                                                                 |
| Shared              | After a second consumer: a `shared` folder inside the app, or a package when both apps need it                                                    |
| Domain logic        | The service or domain module of an API slice; catalog and surface rules in their packages                                                         |
| Infrastructure      | `apps/api/src/platform`, or the package that isolates the vendor                                                                                  |
| UI components       | The feature's `components/`; catalog components in `packages/renderer`                                                                            |
| Hooks               | In `packages/renderer`, beside their consumer. Web: the feature's `hooks/`, query hooks included                                                  |
| Utilities, helpers  | API and packages: a module named for what it does, beside its consumer. Web: pure helper functions and short browser functions in `utils/`        |
| Constants           | Beside their single use; shared only when two consumers must agree. Web: the feature's `constants/`                                               |
| Types and contracts | Local types stay local; wire shapes in `packages/contracts`                                                                                       |
| Tests               | Beside the code; database suites in `apps/api/src/testing`; browser flows in `tests/e2e`. Web: test doubles and shared test helpers in `testing/` |

For `apps/web/src` the [folder and coding standard](../architecture/frontend/folder-and-coding-standard.md) decides. In the API and the packages, don't create a generic `utils`, `helpers`, `constants`, `services`, `hooks` or `types` folder. Everywhere, a folder appears with its first real file.

## Quality

| Requirement         | Expectation                                                                           |
| ------------------- | ------------------------------------------------------------------------------------- |
| Correctness         | The behaviour asked for, including failure, retry and concurrency                     |
| Readability         | Names and structure explain the code                                                  |
| Maintainability     | A change has one obvious place                                                        |
| Testability         | New behaviour has a test that fails without it                                        |
| Accessibility       | Semantic elements, keyboard operation, visible focus, announced status and errors     |
| Security            | Authorization on the server, tenant filter on every query, untrusted input stays data |
| Performance         | No claim without a measurement                                                        |
| Naming              | kebab-case files, and the words the domain already uses                               |
| Documentation       | Updated in the same change when behaviour, layout or commands change                  |
| Comments            | Only for what the code can't say                                                      |
| Lint suppressions   | Each states its reason                                                                |
| Dead code           | Removed, not commented out                                                            |
| Unused dependencies | Removed                                                                               |
| Unnecessary files   | None: no placeholders, no speculative scaffolding                                     |
