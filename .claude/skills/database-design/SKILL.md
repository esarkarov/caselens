---
name: database-design
description: Design PostgreSQL tables, indexes, migrations and queries through Drizzle in packages/db. Use for a schema change or a slow query.
---

# Database design

## Purpose

A schema that keeps tenants apart, holds its invariants and answers the product's queries.

## When to use

A new or changed table, column, constraint, index, migration or query.

## Workflow

1. Write down the data, who owns it and the queries it must answer.
2. Design the table and its constraints (below).
3. Derive indexes from the queries, not from the columns.
4. Edit `packages/db/src/*-schema.ts`, then run `pnpm --filter @caselens/db db:generate`.
5. Read the generated SQL. Consider existing rows and locks; migrations only roll forward.
6. Apply with `pnpm db:migrate` and run `pnpm test:integration`.
7. For a slow query, read `EXPLAIN (ANALYZE, BUFFERS)` on realistic data before and after.

## CaseLens conventions

- Product tables: prefixed text id, `organization_id` not null and leading an index, `created_at timestamptz(3)` ([ADR 0007](../../../docs/adr/0007-phase-2-backend.md#data-layer)).
- Child tables keep `organization_id` and a composite foreign key to the parent.
- The API role can't update or delete `audit_log`; new tables get their grants through `pnpm db:migrate`.
- `apps/api` builds queries with the operators `@caselens/db` exports; it can't import Drizzle.
- A committed migration is never edited. [Runbook](../../../docs/runbook.md) covers running them.

## Upstream guidance

Read `.claude/skills/postgres-best-practices/SKILL.md` for indexing, pagination and locking.

## CaseLens overrides

- Every query filters by `organizationId`, and it usually comes first in a composite index.
- Schema changes go through Drizzle and generated migrations, not hand-written DDL in a console.
- Isolation is enforced in repositories and by composite keys; row-level security isn't used.
- Extensions, queues and `SKIP LOCKED` workers are not part of this architecture.

## Common mistakes

- An index without the tenant column, or one that duplicates a constraint's index.
- Offset pagination on a growing table.
- Floats or formatted strings for amounts.
- `drizzle-kit migrate` or `push`.

## Deliverables

Tables and constraints, query-to-index mapping, the migration, test results and rollout risks.

## Official documentation

[PostgreSQL indexes](https://www.postgresql.org/docs/18/indexes.html), [using EXPLAIN](https://www.postgresql.org/docs/18/using-explain.html), [Drizzle migrations](https://orm.drizzle.team/docs/migrations).
