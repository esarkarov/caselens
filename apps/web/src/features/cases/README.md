# Web feature: cases

A plain case list that opens a case's workspace. The queue with filters and paging is Phase 6.

- `components/case-list.tsx` — the first page of visible cases.
- `queries.ts` — query keys, `useCases` and `useCase` (also used by the workspace header).

Server Components render the shell. The list is fetched in the browser with TanStack Query ([ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)).
