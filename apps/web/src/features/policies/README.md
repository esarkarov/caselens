# Web feature: policies

The policies screen at `/policies`, linked for every role, and the policy reads the renderer hosts use ([ADR 0007](../../../../../docs/adr/0007-phase-2-backend.md), [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md), roadmap M-6). It only reads: `GET /api/v1/policies` and `GET /api/v1/policies/:versionId`, which any member may call. Nothing here can change a policy.

- `queries.ts` — the list and version queries and their keys, whose values are those the workspace used before M-6 (`['workspace', 'policies']` and `['workspace', 'policies', versionId]`), so cached reads still match. `findPolicyClause` finds a clause a surface cites, the active version first; the workspace and the replay import it from here.
- `components/policy-list.tsx` — a table of every version with its status, creation time and the refund approval limit of each role, exactly as the server answers, in minor units and without a currency, because a policy records none. Each version's clauses open on demand. Loading, no version, `403`, `401` and other failures each have their own words and show no table. The approval lifetime is not shown: ADR 0013 gives it no screen.
- M0: the creation time reads "2 Dec 2026, 09:30 UTC" (`shared/lib/utc-time.ts`), and the table scrolls sideways inside its labelled region (`shared/ui/scroll-region.tsx`), not the page, down to 320 px.
- M12a: `index.ts` also exports `policiesQuery`, which the workspace's record pane reads for the refund limits. It shows them as money; this screen keeps minor units until M15, so the two differ until then.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
