# Web feature: cases

Case queue and case list.

Not implemented yet (target: Phases 5–6, [ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (query-key factory, query options and TanStack Query hooks over `shared/api-client`), `index.ts` (public surface, the only file other code imports, as `@/features/<name>`), colocated `*.test.tsx`. Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).

Server Components render the shell. The case list is fetched in the browser with TanStack Query ([ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)).
