---
name: refactoring
description: Restructure code in small steps without changing behaviour. Use for moving, renaming, extracting or simplifying existing code.
---

# Refactoring

## Purpose

Improve structure while behaviour stays provably the same.

## When to use

Code works but is hard to change, duplicated or in the wrong place. If behaviour must change too, finish the refactor first and change behaviour as a separate step.

## Workflow

1. State the goal, and what you will not touch.
2. Find every user of what you change.
3. Check that tests cover the behaviour. Where they don't, add a test that passes before you start.
4. Change one thing at a time and keep `pnpm typecheck` and the nearest tests green.
5. Delete what became unused, including its tests and documents.
6. Run `verify-change`, then read your diff for behaviour that moved with the code.

## CaseLens conventions

- Exports of `contracts`, `catalog` and `renderer` are frozen: nothing is removed, renamed or narrowed ([ADR 0008](../../../docs/adr/0008-generative-ui-runtime.md#additive-exports-review-step)).
- Committed migrations are never edited, and a catalog snapshot is never regenerated to make a refactor pass.
- In `apps/web/src`, move no file without the owner's approval ([rules for a move](../../../docs/architecture/frontend/refactoring-roadmap.md)). The target and the order of the work are in the [standard](../../../docs/architecture/frontend/folder-and-coding-standard.md#1-core-rule).
- A change that moves a file also moves its protection: the rule in `.dependency-cruiser.cjs` or ESLint, its planted violation and every `tests/repo` test that reads the file by path. Prove the rule still fires. A rule that no longer matches gives no error, and no file may lose a rule without the owner's approval.
- Move files with ordinary file operations; Git writes belong to the owner, and the commit plan lists both paths.

## Common mistakes

- Mixing a refactor with a fix or a feature in one change.
- Changing tests and code together so that nothing proves equivalence.
- Extracting an abstraction for one caller.
- Reformatting or reordering files you didn't need to touch.

## Deliverables

What changed structurally and why, evidence of unchanged behaviour, anything deliberately left, and a commit plan.

## Official documentation

[Refactoring catalog](https://refactoring.com/catalog/).
