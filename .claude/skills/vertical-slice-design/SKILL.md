---
name: vertical-slice-design
description: Plan a feature as cohesive slices across contracts, database, API and web. Use before building something a user can see end to end.
---

# Vertical slice design

## Purpose

Deliver one user-visible behaviour through every layer it needs, and nothing it doesn't.

## When to use

A new or extended feature that touches more than one workspace. For a change inside one layer use that layer's skill.

## Workflow

1. Write the behaviour and its acceptance in a few lines, from the task and the PRD.
2. Find the existing slices, contracts and tables that already cover part of it.
3. Contracts: list every new export and union member. They need Gate A approval (`gate-a-review`).
4. Data: tables, indexes, the organization scope and a generated migration (`database-design`).
5. API: repository, service and routes in `apps/api/src/features/<name>/` (`backend-domain-design`, `fastify-api-design`).
6. Web: the feature folder with `components/`, `hooks/`, `api/` and what else it really needs, and a thin page in `app/` (`nextjs-app-router`).
7. Name the test for each behaviour and its level (`testing-strategy`).
8. Order the work so that each step passes the checks on its own.

## CaseLens conventions

- API slices and the wiring in `src/runtime.ts` and `src/app.ts`: [apps/api/CLAUDE.md](../../../apps/api/CLAUDE.md).
- Web folders and names: [folder and coding standard](../../../docs/architecture/frontend/folder-and-coding-standard.md). Every file has a folder for its responsibility; take only the [finished slices](../../../docs/architecture/frontend/refactoring-roadmap.md#finished-slices) as an example.
- `index.ts` is the public entry of a feature in both apps, inside the depth limit. An API slice holds what it needs ([ADR 0001](../../../docs/adr/0001-monorepo-layout.md) and its amendments).
- A folder appears with its first real file. Each API slice has a `README.md`; update it.
- Shared code waits for a second consumer.

## Common mistakes

- Building a whole layer for several features before any of them works.
- Placeholder folders and files for later phases.
- A hand-written type for a shape that `contracts` already infers.
- Reaching into another feature past its `index.ts`.
- Leaving authorization or tenant isolation to a later step.

## Deliverables

A plan listing files per workspace, exports needing approval, the migration, tests, documents to update and open questions.

## Official documentation

The framework guides referenced by the layer skills. This skill rests on repository records.
