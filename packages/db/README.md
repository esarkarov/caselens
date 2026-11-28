# @caselens/db

Persistence. The only package allowed to import `drizzle-orm` / `drizzle-kit`.

- **May import:** `@caselens/contracts`, `drizzle-orm`, `drizzle-kit`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** Drizzle schema, migrations, typed client factory, test helpers (Phase 2). `drizzle-kit` is installed but no `drizzle.config.ts` exists yet: it will read the database URL, which needs the env exception decision recorded in ADR 0002.
