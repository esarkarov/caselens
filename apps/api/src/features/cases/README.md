# Feature slice: cases

Case queue and case detail. `GET /api/v1/cases` (filters `status`, `type`, `assignee`; opaque cursor over `(created_at, id)` descending) and `GET /api/v1/cases/:caseId`.

Visibility is enforced in `service.ts`: `tier1` sees only cases assigned to them, `tier2` and `manager` see every case in the organization, and `admin` gets `403`. Cases outside a caller's visibility return `404`. The `assignee` filter narrows within that visibility and never widens it: `tier1` is always held to their own id, and another id gives them an empty page. The web's "Assigned to me" sends the caller's own id ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md), slice S10c; `testing/case-list-filter.int.test.ts`). Other slices use `getVisible` and `existsInOrganization` from `index.ts`.

`order-delay.ts` (GA-4) is the one place that counts how late an order was: calendar days, weekdays and the list of those weekdays, in UTC. `case-data.ts` puts them on the row of `getOrder`, only when the delivery is after the promise ([ADR 0010 amendment](../../../../../docs/adr/0010-agent-integration.md#amendment-2026-12-27-the-server-counts-the-days-of-a-delay-ga-4-ga-5)).
