---
name: postgres-best-practices
description: Supabase PostgreSQL rules for indexes, access patterns and locking, reviewed subset. Read through database-design.
disable-model-invocation: true
license: MIT
metadata:
  author: supabase
  version: '1.1.1'
---

> Vendored, reviewed subset. The records of this repository and the `CaseLens overrides` of the `database-design` skill win. Provenance: `docs/claude-code/third-party-skills.md`.

# Postgres best practices

Performance guidance for PostgreSQL, maintained by Supabase. This copy holds the references below.

## Rules

- [references/query-composite-indexes.md](references/query-composite-indexes.md)
- [references/query-covering-indexes.md](references/query-covering-indexes.md)
- [references/query-index-types.md](references/query-index-types.md)
- [references/query-missing-indexes.md](references/query-missing-indexes.md)
- [references/query-partial-indexes.md](references/query-partial-indexes.md)
- [references/data-batch-inserts.md](references/data-batch-inserts.md)
- [references/data-n-plus-one.md](references/data-n-plus-one.md)
- [references/data-pagination.md](references/data-pagination.md)
- [references/data-upsert.md](references/data-upsert.md)
- [references/lock-advisory.md](references/lock-advisory.md)
- [references/lock-deadlock-prevention.md](references/lock-deadlock-prevention.md)
- [references/lock-short-transactions.md](references/lock-short-transactions.md)
- [references/monitor-explain-analyze.md](references/monitor-explain-analyze.md)
- [references/schema-foreign-key-indexes.md](references/schema-foreign-key-indexes.md)
