# Web feature: approvals

Human approval of proposed actions.

Not implemented in Phase 1 (target: Phase 5). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (TanStack Query hooks over `shared/api-client`), `index.ts` (public surface), colocated `*.test.tsx`.

The UI only submits approval intents; execution happens on the server.
