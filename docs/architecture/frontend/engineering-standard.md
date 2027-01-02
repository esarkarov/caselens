# Web engineering standard

**The owner's current prompt comes first,** also before this standard: [root rule](../../../CLAUDE.md#the-owners-prompt-comes-first).

**Status:** Approved by the owner, 30 December 2026 ([ADR 0016](../../adr/0016-web-responsibility-folders.md), amendment).
**Read it for:** the criteria behind a design: services, guards, splitting, the words of a result and the limits of tests. The layers, where a file goes, what it may import and how it is written are in the [folder and coding standard](folder-and-coding-standard.md), and this document does not repeat them. If the two disagree, that one wins.

Existing code that differs changes only in an approved batch. A difference is no reason for a change on the side.

## 1. Principles

- **One reason to change.** Transport, rule, words, state and picture are five different reasons.
- **One owner** for each piece of state and each rule. Others receive it as a value or a function. Two components that need one server answer observe one query.
- **Composition over inheritance.** Small parts are put together by props, hooks and functions, as `Investigation` connects its hooks.
- **Dependencies are passed in where it counts.** A service names what it needs as an interface and gets it through its constructor, as `WorkspaceCommandService` does. A repository imports the object of `api/` directly.
- **Testable without the layer above.** A rule is tested without a screen, and a repository without `fetch`.
- **The same layers in every feature with data from the server.** Every other folder only for a real file.
- **A new case breaks the build until it is handled:** a union and an exhaustive `switch`, never a `default` that hides it.
- **State that protects something is private** to the code that guards it.
- **Shared only for a second real consumer** with the same reason to change. Similar lines alone are no reason.

## 2. What is this code?

The table [Where does a file go?](folder-and-coding-standard.md#2-where-does-a-file-go) answers it. If two answers fit, the owner decides. One question needs a criterion:

**Repository or service?** A repository holds the steps of one operation and keeps nothing between two calls, as `approvalsRepository.submitDecision` does. A service is right only where several operations share guarded state, as in `WorkspaceCommandService`.

## 3. Data access

The layers and what each may do are in the [standard](folder-and-coding-standard.md#1-core-rule).

Values:

- **Checked once,** at the request. Inside the app TypeScript is enough. An answer that breaks the contract is an `ApiContractError` and never reaches a component as data.
- **Dates** stay ISO texts until they are shown or compared. `shared/utils/utc-time.ts` formats them in UTC.
- **Money** stays in whole minor units until `formatMinor`.
- **Missing** is `null` where the contract says so. Don't turn it into `0` or an empty text.

Commands and the cache:

- `staleTime: 0` where another person can change the list, as in approvals and audit.
- A command never changes the cache with a guess. After every answer, also after a failed one, the hook that sent it invalidates the keys it may have changed.
- A fresh read after a conflict skips the cache. A repository reads directly through `api/`.
- No optimistic update for actions, approvals, rejections, refunds, roles, runs and sign-out. The server decides about money and permission.
- The hook of a command returns what is on its way, not only that something is, so the page can show it on the button that was used (`changing` in `useRoleChange`, `rejectedRequest` in `useWorkspaceCommands`). This is for display and is no guard.
- A hook that derives a value from queries returns the value and not the query objects, as `useWaitingCount` does.

## 4. Mapper and repository

When each is right and what it looks like is in the [standard](folder-and-coding-standard.md#mappers). For errors:

- **A mapper throws nothing.** A value it can't convert is part of its result: `refund` is `null` when its arguments can't be parsed.
- **A repository passes the error of a read on unchanged,** so that the hook and the page can judge it. The error of a command becomes an outcome.

## 5. Functions and classes

- **A function** for a rule, a format, a component, a hook or a mapper.
- **An object of functions, without state,** for the requests and the repository of a feature, as `approvalsApi` and `approvalsRepository`. No class and no interface around it.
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

One clear "yes" to 1 or 2, or a "yes" to both 3 and 4, and the block leaves. Otherwise it stays. The number of lines is not a question. Without React it goes where section 2 says; state or an effect becomes a hook; a picture becomes a component in its own file.

- An inner function that returns a whole part of the page is a component without a name. Give it one, and its own file.
- Apart from queries and mutations, which always have a hook, not every component needs one. Don't make one only for shorter code.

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

- **What is replaced:** nothing for a rule, a format, a mapper, a schema or an error reader; the methods of the `api/` object, with typed fakes, for a repository; the ports for a service; `fetch` or the methods of the repository for a hook; `fetch` and `EventSource` for a screen.
- **Mocks stand only at a border:** the methods of the `api/` object and of the repository, ports, `fetch`, `EventSource`, the clock, the page address. Never another module of our own.
- Read the request that was sent, not the function that was called.
- **A guard against two fast clicks** is proven by two calls before React draws again, in one `act`. A `dblClick` lets React draw in between, so it proves the locked button and not the guard.
- **A service with a guard** has a test for the failure of each dependency: before the request, during it, and while the answer is processed.

A refactoring that keeps the behaviour, in the order of [rule 8](folder-and-coding-standard.md#1-core-rule):

1. Missing tests come first, in their own commit, and are green on the old code. A test for an approved change of behaviour comes with the change.
2. The assertions of an existing test stay: inputs, expected values and their number. Only an import path or the name of a function, type or field may change, also the name of a field in an expected object (owner, 2 January 2027). Where a function takes the model in place of the server's shape, the test builds the same input with the shared builder and the mapper.
3. The outer tests stay, also when the new unit has its own. They prove the wiring.
4. An error that is found is written down and corrected later, in its own commit.

## 10. Public entries

- The `index.ts` of a feature exports what a route or an approved feature needs, and nothing else.
- Hooks of a screen, requests, mappers, repositories, services, factories, ports, outcomes and keys of a feature stay private.
- A new export of a feature or entity needs a consumer in the same change and the owner's approval.

## 11. What checks this

The import rules and lint limits are in the [guide](../../frontend-architecture.md#what-enforces-what), and TypeScript with `switch-exhaustiveness-check` finds an unhandled outcome. No tool can judge the rest: the right folder, whether a hook only composes, the splitting rule, one owner of state, the words, and tests first. Ask in a review:

1. Which row of the table in section 2 is this file?
2. Who owns each piece of state, and who else can write it?
3. What does the person read when the answer is lost, broken or refused?
4. Which test fails if the guard is removed? Is it free after an exception, and only where that is safe?
5. Does a mapper, a model or a service meet its criterion, and what in the code proves it?
