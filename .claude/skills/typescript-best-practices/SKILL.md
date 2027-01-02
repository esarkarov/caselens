---
name: typescript-best-practices
description: Write sound TypeScript for types, boundaries, errors and async code. Use when designing a type or public API, or fixing a type error.
---

# TypeScript best practices

## Purpose

Types that catch real mistakes and stay easy to read.

## When to use

Modeling data or state, public package types, runtime boundaries, or a compiler or typed-lint error that isn't obvious.

## Workflow

1. Model the valid states; make invalid ones unrepresentable where it stays simple.
2. At a boundary, take `unknown` and parse it with a schema.
3. Let inference work inside a module; annotate exported APIs.
4. Narrow instead of asserting, and handle every union member.
5. Run `pnpm typecheck` and `pnpm lint`.

## CaseLens conventions

- Compiler presets in `packages/config/tsconfig`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`. Don't relax them.
- Shared shapes are the inferred types of `@caselens/contracts`, named like their schema. No second interface for one.
- `interface` for a named object shape, `type` for unions. In `apps/web` the [standard](../../../docs/architecture/frontend/folder-and-coding-standard.md#9-typescript-and-contracts) decides. String-literal unions, never `enum`.
- Type-only imports and exports use `import type` and `export type`.
- Discriminated unions with exhaustive `switch`.
- No `any`. An assertion or `eslint-disable` needs a stated reason; code under the web standard has no `eslint-disable`.
- Errors: throw `Error` subclasses with a `cause`; catch `unknown` and narrow. In the API use `platform/errors`.
- Async: no floating promises; pass `AbortSignal` through; run independent work together.
- Constants and configuration live next to their use. Configuration arrives by injection.

## Common mistakes

- `as` to silence a mismatch the schema should have caught.
- Optional properties set to `undefined` under `exactOptionalPropertyTypes`.
- Generics with one instantiation, or conditional types where a union would do.
- Trusting `JSON.parse`, a request body or a tool argument without parsing.

## Deliverables

Types changed and why they are sound, public API effects and check results.

## Official documentation

[Narrowing](https://www.typescriptlang.org/docs/handbook/2/narrowing.html), [TSConfig reference](https://www.typescriptlang.org/tsconfig/), [Zod](https://zod.dev). AI SDK types: `packages/agent/node_modules/ai/docs/`.
