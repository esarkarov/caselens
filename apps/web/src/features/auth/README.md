# Web feature: auth

Sign-in / sign-out screens and session-aware guards.

Not implemented in Phase 1 (target: Phase 2). Planned files: `components/` (kebab-case `.tsx`, PascalCase exports), `queries.ts` (TanStack Query hooks over `shared/api-client`), `index.ts` (public surface), colocated `*.test.tsx`.

Server Components for pages; auth state comes from the API (same-origin cookies), never from the client.
