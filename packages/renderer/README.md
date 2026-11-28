# @caselens/renderer

Deterministic client-side rendering of validated surfaces. The model never emits React/HTML; this package maps validated catalog data to React components.

- **May import:** `@caselens/catalog`, `@caselens/contracts`, `react`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** `useSyncExternalStore` surface store, component registry, renderer, catalog React components, event sequencer, SSE client (Phase 3).
