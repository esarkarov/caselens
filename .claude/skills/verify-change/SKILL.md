---
name: verify-change
description: Verify a CaseLens change before saying it works, covering the CI sequence, a clean-copy run, planted violations and the report. Use after implementing a change or when asked to verify one.
---

## In the working tree

Run in CI order and fix before moving on:

1. `pnpm format:check`
2. `pnpm lint`
3. `pnpm typecheck`
4. `pnpm test --force`, and check that Turborepo reports 0 cached
5. `pnpm check:boundaries`
6. `pnpm db:up`, then `pnpm db:migrate` (asks the owner)
7. `pnpm test:integration`
8. `pnpm build`
9. `pnpm test:e2e` (once per machine first: `pnpm e2e:install-browsers`)

Integration and end-to-end tests need Docker. If it isn't running, say so; don't report those steps as passed.

## In a clean copy

This catches files that exist only on this machine. Write the scratch directory's full path out in each command: the guards can't check a path held in a variable.

1. Copy the output of `git ls-files -co --exclude-standard -z` into a new folder in the scratch directory (`xargs -0 -I{} cp --parents "{}" "<folder>"`).
2. As a command of its own, with nothing before or after it: `cp "<folder>/.env.example" "<folder>/.env"`, both times with the full path of the copy. The guard refuses every other way to write a `.env` file. Never a relative path: after a `cd` that failed, it replaces the owner's own file.
3. In the folder: `pnpm install --frozen-lockfile`, then the sequence above.

The copy has no `.git`, so the hook tests expect migration edits to be blocked there.

## Prove new rules

For every new rule, guard or test, plant the defect it should catch in the clean copy, show the check failing, and restore the file. A check that never failed is not proven.

## When the web root-layout chain changes

Measure the baseline route again with the method in [audit F.2](../../../docs/frontend-stack-audit.md#f2-measured-bundle-impact) and compare it with the figure in [frontend architecture](../../../docs/frontend-architecture.md#performance).

## Report

Give each command and its result, with counts. Put everything you did not run, or that only CI, a real browser or a live model can show, under "Not proven locally". Confirm `git status` lists only the files you meant to change.
