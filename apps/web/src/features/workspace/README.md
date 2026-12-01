# Web feature: workspace

The investigation workspace that renders agent-built surfaces.

Not implemented yet (target: Phases 5–6, [ADR 0009](../../../../../docs/adr/0009-frontend-stack.md)). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (query-key factory, query options and TanStack Query hooks over `shared/api-client`), `index.ts` (public surface, the only file other code imports, as `@/features/<name>`), colocated `*.test.tsx`. Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).

Client Components. Surface state will live in a `useSyncExternalStore` store provided by `@caselens/renderer`, fed by the SSE event stream. The model never emits React/HTML: only validated catalog data reaches the renderer.
