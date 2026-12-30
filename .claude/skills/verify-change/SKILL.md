---
name: verify-change
description: Verify a CaseLens change before saying it works, with the checks its risk needs and a report of what is left to CI. Use after implementing a change or when asked to verify one.
---

GitHub CI is the clean-copy check. Never run a local clean copy unless the owner asks for one.

## Choose the checks

Take the highest level that any part of the change reaches.

| Level  | Change                                                                           | Run                                                                                  |
| ------ | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Small  | Text, style, docs, prompt                                                        | `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and the related tests             |
| Normal | Everything else                                                                  | The small checks, all of `pnpm test`, and only the related integration and e2e specs |
| Risky  | Contract, migration, authentication, authorization, tenancy, money, dependencies | The full CI order below, in the working tree                                         |

- Run each check once, on the final state, not for every planned commit. After a fix, rerun only what the fix affects.
- Use the Turborepo cache, without `--force`.
- Skip the baseline run when the tree is clean and CI is green on that commit.
- Repeat an e2e spec only when a test was flaky.
- Run `pnpm test:stories` when a story, `.storybook/`, a component with a story, the renderer or the styles change. It needs no Docker.

Never run `db:migrate`, `db:seed` or `db:reset` against the owner's development database. If a check needs migrations, use your own temporary database, or leave it to CI.

Related specs only: `pnpm test:integration <file>`, and `pnpm --filter @caselens/e2e exec playwright test <file> --no-deps --workers=1` (without `--no-deps`, the projects it depends on run too). The [e2e README](../../../tests/e2e/README.md) has the rule for `--no-deps`.

## Full CI order

1. `pnpm format:check`
2. `pnpm lint`
3. `pnpm typecheck`
4. `pnpm test`
5. `pnpm check:boundaries`
6. `pnpm db:up`, then `pnpm db:migrate` (your own temporary database, or CI)
7. `pnpm test:integration`
8. `pnpm build`
9. `pnpm test:e2e` (once per machine first: `pnpm e2e:install-browsers`)

Integration and end-to-end tests need Docker. If it isn't running, say so; don't report those steps as passed.

## Mutation proofs

Only for security, money and calculations, at most three per change: break the behaviour in the working tree, show the test failing, and undo the edit.

## When the web root-layout chain changes

Measure the baseline route again with the method in [audit F.2](../../../docs/frontend-stack-audit.md#f2-measured-bundle-impact) and compare it with the figure in [frontend architecture](../../../docs/frontend-architecture.md#performance).

## Report

Give each command that ran and its result, with counts, and name the checks left to CI. Put what only CI, a real browser or a live model can show under "Not proven locally". Confirm `git status` lists only the files you meant to change.
