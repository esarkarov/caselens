# Web engineering standard

**The owner's current prompt comes first,** also before this standard: [root rule](../../../CLAUDE.md#the-owners-prompt-comes-first).

**Status:** Approved by the owner, 30 December 2026 ([ADR 0016](../../adr/0016-web-responsibility-folders.md), amendment).
**Read it for:** what one file may be responsible for. Where a file goes, what it may import and how it is named is in the [folder and coding standard](folder-and-coding-standard.md). If the two disagree about a place, that one wins.

Existing code that differs changes only in an approved batch. A difference is no reason for a change on the side.

## 1. Principles

- **One reason to change.** Transport, rule, words, state and picture are five different reasons.
- **One owner** for each piece of state and each rule. Others receive it as a value or a function. Two components that need one server answer observe one query.
- **Composition over inheritance.** Small parts are put together by props, hooks and functions, as `Investigation` connects its hooks.
- **Dependencies are passed in where it counts.** A workflow of several steps names what it needs as an interface and gets it as an argument, as `sendCommand` and `sendDecision` do.
- **Testable without the layer above.** A rule is tested without a screen, and a workflow without `fetch`.
- **The same criteria everywhere, not the same folders.**
- **A new case breaks the build until it is handled:** a union and an exhaustive `switch`, never a `default` that hides it.
- **State that protects something is private** to the code that guards it.
- **Shared only for a second real consumer** with the same reason to change. Similar lines alone are no reason.

## 2. What is this code?

Ask from the top. The first "yes" decides.

```text
1. Does it draw something?                                    → component
2. Does it send ONE request or describe ONE query?            → request or query options in api/
3. Does it keep a connection open, outside React?             → function with passed-in dependencies in api/
4. Does it coordinate several steps with the server?
     a. one operation, no state between calls                 → function with ports in api/
     b. several operations that share guarded state           → service
5. Does it hide several sources, or complex access,
   behind one interface that somebody really replaces?        → repository
6. Does it convert a contract shape into a model of the app?
     a. it formats, renames, or changes little                → pure function in utils/
     b. it transforms, normalises or converts with meaning    → mapper
7. Does it need React state, context or a browser event?      → hook in hooks/
8. Is it a rule, a calculation or a format?                   → pure function in utils/
9. Does it check input that a person or an address gives?     → schema in schemas/
```

If a function would only forward a call, don't write it. If two answers fit, the owner decides.

A service stands in `services/` of its feature. There is no repository or mapper folder today. Each comes with its first real file and the owner's approval, together with its import rules.

| Code                                                | Answer                                      |
| --------------------------------------------------- | ------------------------------------------- |
| `requestAction` in `workspace/api/session-commands` | 2: a request                                |
| `caseAuditQuery` in `audit/api/audit`               | 2: one source, also when it has pages       |
| `createSessionStream` in `workspace/api`            | 3: a connection with state                  |
| `sendCommand`, `sendDecision`                       | 4a: a function with ports                   |
| `WorkspaceCommandService`                           | 4b: a service                               |
| `useApprovals`                                      | 7: a query with polling, so added behaviour |
| `standingOf`, `usageByDay`, `formatMinor`           | 8: a rule, a calculation, a format          |
| `UsageRangeForm` with its schema                    | 1 and 9: a component and a schema           |

## 3. Data access

```text
server → apiGet(path, Schema) → query options → useQuery in a component or hook → rule or format in utils/ → screen
```

What each part may do:

- **A request** builds the address, encodes ids and names the schema. It knows no React and no query key.
- **Query options** name key, function and freshness. They don't poll or read context.
- **A workflow in `api/`** defines its ports and owns the order of the steps, the handling of a conflict, the fresh reads and the result. It doesn't import its transport and holds no React state.
- **A hook** composes: it fills the ports with the real request functions, starts the workflow, polls, holds UI state and makes the cache old. It contains no step, order or decision of a workflow, and no sentence.
- **A component** uses options and shows states. It sends no request.

Values:

- **Checked once,** at the request. Inside the app TypeScript is enough. An answer that breaks the contract is an `ApiContractError` and never reaches a component as data.
- **Dates** stay ISO texts until they are shown or compared. `shared/utils/utc-time.ts` formats them in UTC.
- **Money** stays in whole minor units until `formatMinor`.
- **Missing** is `null` where the contract says so. Don't turn it into `0` or an empty text.

Commands and the cache:

- `staleTime: 0` where another person can change the list, as in approvals and audit.
- A command never changes the cache with a guess. After every answer, also after a failed one, the hook that sent it invalidates the keys it may have changed.
- A fresh read after a conflict skips the cache: `client.query({ ...options, staleTime: 0 })` or a direct read.
- No optimistic update for actions, approvals, rejections, refunds, roles, runs and sign-out. The server decides about money and permission.
- The hook of a command returns what is on its way, not only that something is, so the page can show it on the button that was used (`changing` in `useRoleChange`, `rejectedRequest` in `useWorkspaceCommands`). This is for display and is no guard.
- A hook that joins queries returns a value and not the query objects, as `useWaitingCount` does.

## 4. Mapper and repository

|               | Mapper                                                                                    | Repository                                                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Right when    | A meaningful conversion between a contract and a model of the app. One consumer is enough | Complex access behind one interface, several sources, an inversion that is really used, clearly better tests |
| Not right for | A format for display, another name for a field, another trivial change                    | One source, methods that only forward                                                                        |
| Form          | A pure function `toX(contract)`, no interface                                             | An interface for the consumer, one class, requests through the constructor                                   |
| Errors        | Throws nothing. A value it can't convert is part of its result                            | Passes `ApiError` and `ApiContractError` on unchanged                                                        |

## 5. Functions and classes

- **A function** for a rule, a format, a component, a hook or one operation. With ports, if the operation has several steps.
- **A closure behind an interface** for a connection or a small life cycle with one main operation, as `createSessionStream`.
- **A class** only where several public operations share private state that must stay right together. That is a service. Its state is private (`#`), and its constructor has no effect outside itself.
- **An interface** for what a workflow needs from outside, because its tests pass another implementation. Not for the only implementation of something.
- **A factory function** creates a service and connects it to the real requests. The hook calls it once, in the first state of `useState`. An instance with state never stands in a module: Client Components are also rendered on the server, where one module serves all requests.
- No class around one function, no inheritance for reuse (error classes extend `Error`), no container library.

**Guards of a service.** `busy` is released in `finally`, so it is free after every end. Only `busy` is released in this way: after an unexpected error the result is not known, so the request and its key stay, and the next try is a repeat. A guard elsewhere is released after an unexpected error only when it is proven that a second try is safe. The approval decision and the role change have this proof: a test of the API sends the same request twice and finds nothing written a second time.

**An unexpected error** in a workflow is no outcome. It isn't swallowed and gets no invented result; the workflow passes it on. The hook then says that the result is not known, without naming a cause ([words](#8-words-for-the-result-of-a-command)), reads the data again and passes the error on too. If nothing was sent, it claims no result.

## 6. Components and hooks

Go through the blocks of a component and ask for each:

1. Does it change for another reason than the rest?
2. Does it hold state or an effect that the rest doesn't need?
3. Could a test prove it without the picture, and is that worth it?
4. Does somebody else use it?

One clear "yes" to 1 or 2, or a "yes" to both 3 and 4, and the block leaves. Otherwise it stays. The number of lines is not a question. Without React it goes where section 2 says; state or an effect becomes a hook; a picture becomes a sibling component.

- A private helper with one consumer stays with it, such as `initialOf` in `account-menu.tsx`.
- An inner function that returns a whole part of the page is a component without a name. Give it one.
- Not every component needs a hook. Don't make one only for shorter code.

## 7. Types and state

- Model a result as a union with `kind`, not as two booleans that must not both be true.
- An address is untrusted: one parser reads it. An error body is read by `shared/api-client` or with `safeParse`.
- A type assertion needs a reason that the compiler can't see. A check is better.
- If a click has to be answered before the next drawing, the owner of the value stands outside React's state, and the state is a copy for drawing. No callback decides with the copy.
- A guard has one owner. A ref with a reason of React, such as focus, is no guard.
- An effect never copies one state into another.

## 8. Words for the result of a command

| What is known                                                                | Say                                                                                      | Never                                   |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------- |
| The server refused before doing anything                                     | "Not done: …" or "Not started: …"                                                        | "Try again" when it can't help          |
| No answer came                                                               | "No answer from the server, …"                                                           | "Not done"                              |
| An answer proves nothing: `500`, `502`, `503`, `504` or an unreadable answer | "…, so the result is not known. Check the case before you try again."                    | "No answer"                             |
| An unexpected error in our own code, after a request went out                | "Something went wrong, so the result is not known. Check the case before you try again." | "The server …": it may not be the cause |
| The server stored it                                                         | "Done: …" with the server's summary                                                      | A success before the server said so     |

Today some words differ, and they change only by the owner's decision: the rejection of a proposal, a role change after an unexpected error, and a status that no reader names, such as `413`.

## 9. Tests

- **What is replaced:** nothing for a rule, a format, a mapper, a schema or an error reader; the ports, with typed fakes, for a workflow, a service or a repository; `fetch` for a hook; `fetch` and `EventSource` for a screen.
- **Mocks stand only at a border:** ports, `fetch`, `EventSource`, the clock, the page address. Never a module of our own.
- Read the request that was sent, not the function that was called.
- **A guard against two fast clicks** is proven by two calls before React draws again, in one `act`. A `dblClick` lets React draw in between, so it proves the locked button and not the guard.
- **A service with a guard** has a test for the failure of each dependency: before the request, during it, and while the answer is processed.

A refactoring that keeps the behaviour:

1. Missing tests come first, in their own commit, and are green on the old code. A test for an approved change of behaviour comes with the change.
2. The assertions of an existing test stay: inputs, expected values and their number. Only an import path or the name of a function, type or field may change, also the name of a field in an expected object (owner, 2 January 2027).
3. The outer tests stay, also when the new unit has its own. They prove the wiring.
4. An error that is found is written down and corrected later, in its own commit.

## 10. Public entries

- The `index.ts` of a feature exports what a route or an approved feature needs, and nothing else.
- Hooks of a screen, services, factories, ports, outcomes and keys of a feature stay private.
- A new export of a feature or entity needs a consumer in the same change and the owner's approval.

## 11. What checks this

The import rules and lint limits are in the [guide](../../frontend-architecture.md#what-enforces-what), and TypeScript with `switch-exhaustiveness-check` finds an unhandled outcome. No tool can judge the rest: the answers of section 2, whether a hook only composes, the splitting rule, one owner of state, the words, and tests first. Ask in a review:

1. Which answer of section 2 is this file?
2. Who owns each piece of state, and who else can write it?
3. What does the person read when the answer is lost, broken or refused?
4. Which test fails if the guard is removed? Is it free after an exception, and only where that is safe?
5. Which criterion does a new layer meet, and what in the code proves it?
