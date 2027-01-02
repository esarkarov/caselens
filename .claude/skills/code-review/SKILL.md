---
name: code-review
description: Review a diff for correctness, TypeScript quality, tests and architecture, ranked Critical to Low. Use before saying a change is ready.
---

# Code review

## Purpose

Find defects and real risks that tools don't, and rank them.

## When to use

A finished change, your own or someone else's. This skill replaces Claude Code's bundled `/code-review` here. For a security-sensitive change also use `security-review`.

## Workflow

1. Get the whole change: the diff file you were given, or `git diff HEAD` plus the untracked files of `git status --short --untracked-files=all`.
2. Learn what it is meant to do before judging it.
3. Read the surrounding code and callers, not only the changed lines.
4. Check in the order below.
5. Confirm each finding against the code. Mark what you could not confirm.

From the main session, give a large or risky diff to the `code-reviewer` agent as a file in the scratchpad: it didn't write the code. An agent doing this review doesn't delegate.

## CaseLens conventions

Check, in this order:

1. Behaviour: wrong results, lost updates, races, unhandled failures.
2. The rules no tool checks in the root `CLAUDE.md` and in the nested `CLAUDE.md` of each touched app.
3. New or changed exports of `contracts`, `catalog` or `renderer` without a recorded Gate A approval.
4. Web rules nothing lints: Server Actions, `'use client'` placement, server data fetched in Server Components, types not taken from contracts, an `EventSource` outside `shared/sse`, and what no tool checks of the [eight rules](../../../docs/architecture/frontend/folder-and-coding-standard.md#1-core-rule).
5. Types: unsound assertions, missing runtime parsing, duplicated shapes.
6. Architecture: wrong owner, needless abstraction, duplicated logic, avoidable performance cost.
7. Tests: whether each new behaviour has one that would fail without the change.
8. Documents and comments: claims the code doesn't bear out, unnecessary comments.

| Severity | Meaning                                                             |
| -------- | ------------------------------------------------------------------- |
| Critical | Cross-tenant access, data loss, a security or approval bypass       |
| High     | Wrong behaviour on a realistic path, or an enforced rule undermined |
| Medium   | A likely future defect: missing test, fragile design, drifted docs  |
| Low      | A small real cost worth fixing while here                           |

## Common mistakes

- Repeating what lint, `tsc` or tests already report.
- Style preferences without an engineering consequence.
- A finding without a way to fail.
- Reviewing only the added lines and missing what the change broke elsewhere.

## Deliverables

Findings, most severe first, each with severity, file and line, the defect, a concrete failure scenario and the rule it rests on. With no findings, say so and list what you checked and what you could not.

## Official documentation

This skill rests on repository records: the ADRs and guides linked from the root `CLAUDE.md`.
