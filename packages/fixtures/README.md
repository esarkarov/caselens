# @caselens/fixtures

Synthetic, non-personal support data for development, tests and evals.

- **May import:** `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** Synthetic customers/orders/tickets, labeled cases, policy clauses (Phase 2+).
