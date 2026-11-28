# Web feature: workspace

The investigation workspace that renders agent-built surfaces.

Not implemented in Phase 1 (target: Phase 3). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (TanStack Query hooks over `shared/api-client`), `index.ts` (public surface), colocated `*.test.tsx`.

Client Components. Surface state will live in a `useSyncExternalStore` store provided by `@caselens/renderer`, fed by the SSE event stream. The model never emits React/HTML: only validated catalog data reaches the renderer.
