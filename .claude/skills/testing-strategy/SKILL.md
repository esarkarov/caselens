---
name: testing-strategy
description: Choose the level and shape of tests, from unit and component to integration and end-to-end. Use before writing or fixing tests.
---

# Testing strategy

## Purpose

Tests that fail when behaviour breaks and survive refactoring.

## When to use

Planning tests for a change, reproducing a bug, or a slow, flaky or implementation-bound test.

## Workflow

1. List the behaviours, including the failures that matter.
2. Pick the lowest level that can really catch each one.
3. Write the test first for a bug, and see it fail.
4. Assert on outcomes through public entries.
5. Break the behaviour on purpose, watch the test fail, restore.
6. Run the suite and report what ran and what didn't.

| Level       | Where                                  | Command                 |
| ----------- | -------------------------------------- | ----------------------- |
| Unit        | next to the code, `*.test.ts`          | `pnpm test`             |
| Component   | web and renderer, Testing Library      | `pnpm test`             |
| Integration | `apps/api/src/testing/*.int.test.ts`   | `pnpm test:integration` |
| Repository  | `tests/repo`: boundaries, hooks, rules | `pnpm test`             |
| End to end  | `tests/e2e`, Playwright                | `pnpm test:e2e`         |

## CaseLens conventions

- Web: stub `fetch`, fake `EventSource` with `features/workspace/testing/fake-event-source.ts`. MSW is not used.
- API unit tests need no database. Integration suites need `pnpm db:up` and share one database, so scope sweeps and deletes to your tenant.
- The agent is tested with the fake runner or the scripted models of `@caselens/agent`, never a live provider.
- Isolation, locking and constraint rules are proven against PostgreSQL.
- Renderer components get an axe check; contrast is covered by Playwright.
- Fixtures in `packages/fixtures` are data only.

## Common mistakes

- Asserting call counts or internal state that mirror the implementation.
- Mocking the thing under test.
- Sleeping instead of waiting for a condition.
- Loosening, skipping or deleting a test to get a pass.
- Reporting a cached Turbo result as a fresh run; say that it was cached.

## Deliverables

Behaviours and levels, new tests, the observed failure and pass, commands run and known gaps.

## Official documentation

[Vitest](https://vitest.dev/guide/), [Testing Library principles](https://testing-library.com/docs/guiding-principles), [Playwright best practices](https://playwright.dev/docs/best-practices).
