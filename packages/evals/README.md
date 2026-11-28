# @caselens/evals

Offline agent evaluation.

- **May import:** `@caselens/agent`, `@caselens/catalog`, `@caselens/fixtures`, `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** Dataset runner, graders, reports (Phase 6).
