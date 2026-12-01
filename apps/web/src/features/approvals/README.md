# Web feature: approvals

Human approval of proposed actions.

Not implemented yet (target: Phase 5). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (query-key factory, query options and TanStack Query hooks over `shared/api-client`), `index.ts` (public surface, the only file other code imports, as `@/features/<name>`), colocated `*.test.tsx`. Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).

The UI only submits approval intents; execution happens on the server.
