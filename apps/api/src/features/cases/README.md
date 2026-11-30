# Feature slice: cases

Case queue and case detail. `GET /api/v1/cases` (filters `status`, `type`, `assignee`; opaque cursor over `(created_at, id)` descending) and `GET /api/v1/cases/:caseId`.

Visibility is enforced in `service.ts`: `tier1` sees only cases assigned to them, `tier2` and `manager` see every case in the organization, and `admin` gets `403`. Cases outside a caller's visibility return `404`. Other slices use `getVisible` and `existsInOrganization` from `index.ts`.
