---
name: architecture-review
description: Review module boundaries, dependencies, coupling, cohesion and design decisions. Use for a structural change or to ask whether a design fits CaseLens.
---

# Architecture review

## Purpose

Judge whether a structure fits CaseLens and what the smallest better one is.

## When to use

A new or moved package, feature or folder; a new dependency edge or public export; a design that may need a decision record. For line-level defects use `code-review`.

## Workflow

1. State the question and what would change the answer.
2. Read the ADRs that govern the area with all their amendments, and the nested `CLAUDE.md` of each app involved.
3. Read the real imports and public entries. Documents are intent; the code is evidence.
4. Check direction against the graph in [ADR 0002](../../../docs/adr/0002-package-boundaries.md). If you can run commands, run `pnpm check:boundaries`.
5. Weigh cohesion, coupling, feature orientation, testability, the security boundary and whether each abstraction has a second consumer today.
6. Compare at most two options, then recommend one.

## CaseLens conventions

- Principles: [architecture principles](../../../docs/claude-code/architecture-principles.md).
- A modular monolith: one web app, one API, one database ([ADR 0001](../../../docs/adr/0001-monorepo-layout.md)).
- A feature is used only through its `index.ts`; packages only through their public entry.
- Web imports flow `app` → `features` → `entities` → `shared` ([frontend architecture](../../../docs/frontend-architecture.md)).
- The server executes only what a human approved; the agent has no tool that acts.

## Common mistakes

- Judging from a guide without opening the code it describes.
- Adding a layer (`services/`, `managers/`, a repository interface) with one implementation and one caller.
- Recommending queues, brokers, caches or services the product doesn't ask for.
- Treating an old decision as untouchable, or stepping around it. Propose superseding it and say what it costs.
- Loosening a boundary rule so that code passes.

## Deliverables

Current state with file references, the problem and its consequence, the options, one recommendation, the records, rules and tests it would change, and what you did not verify.

## Official documentation

[dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md), [pnpm workspaces](https://pnpm.io/workspaces), [Turborepo](https://turborepo.com/docs).
