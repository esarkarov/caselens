# @caselens/catalog

Closed, versioned catalog of the 16 surface components the agent may compose.

- **May import:** `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** Component definitions, validation, JSON Schema export for the model, fallback surface (Phase 3).
