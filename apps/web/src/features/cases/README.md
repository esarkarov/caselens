# Web feature: cases

Case queue and case list.

Not implemented in Phase 1 (target: Phase 2). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (TanStack Query hooks over `shared/api-client`), `index.ts` (public surface), colocated `*.test.tsx`.

Server Components render the shell. The case list is fetched in the browser with TanStack Query ([ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)).
