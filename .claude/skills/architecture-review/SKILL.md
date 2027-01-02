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
- Web: imports flow `app` → `features` → `entities` → `shared`, and every file has a folder for its responsibility ([web architecture](../../../docs/architecture/frontend/README.md)). Judge a proposal against it.
- A web file moves only with the owner's approval, and its boundary rule, planted violation and path-reading tests move with it.
- The server executes only what a human approved; the agent has no tool that acts.

## Common mistakes

- Judging from a guide without opening the code it describes.
- Adding a layer (`services/`, `managers/`, a repository interface) with one implementation and one caller, or `domain/`, `application/` or `infrastructure/` in the web app. The layers of the web app are decided in its [standard](../../../docs/architecture/frontend/folder-and-coding-standard.md#1-core-rule), `mappers/` and `repositories/` included; `services/` only by its [criterion](../../../docs/architecture/frontend/folder-and-coding-standard.md#services).
- Recommending queues, brokers, caches or services the product doesn't ask for.
- Treating an old decision as untouchable, or stepping around it. Propose superseding it and say what it costs.
- Loosening a boundary rule so that code passes.

## Deliverables

Current state with file references, the problem and its consequence, the options, one recommendation, the records, rules and tests it would change, and what you did not verify.

## Official documentation

[dependency-cruiser rules](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md), [pnpm workspaces](https://pnpm.io/workspaces), [Turborepo](https://turborepo.com/docs).
