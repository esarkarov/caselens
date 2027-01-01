# Web feature: policies

The policies screen at `/policies`, linked for every role ([ADR 0007](../../../../../docs/adr/0007-phase-2-backend.md), [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md), roadmap M-6). It only reads: `GET /api/v1/policies` and `GET /api/v1/policies/:versionId`, which any member may call. Nothing here can change a policy.

- The reads are in `@/entities/policy`: the list and version queries and their keys, whose values are those the workspace used before M-6 (`['workspace', 'policies']` and `['workspace', 'policies', versionId]`), so cached reads still match. `findPolicyClause` finds a clause a surface cites, the active version first; the workspace and the replay use it. `policiesQuery` also gives the workspace's record pane, the approvals page and the settings the refund limits.
- `components/policy-list.tsx` — the version in force, open; every other version below it, closed, named "retired" or "draft" and with "Not in force.". Loading, no version, `403`, `401` and other failures each have their own words and show no table. The approval lifetime is not shown: ADR 0013 gives it no screen.
- `components/policy-version.tsx` — one version's refund limits as money (`shared/utils/money.ts`) and its clauses, whole, in the "Policy" margin. A policy records no currency, so none is shown (design system, decision C). A limit of 0 reads "None".
- `components/policy-skeleton.tsx` (U2) — the shape of a version and of its clauses while they are read. A failed later read keeps what is on the page, with a warning.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
