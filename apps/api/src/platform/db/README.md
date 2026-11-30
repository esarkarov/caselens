# platform/db

No code. The database handle is built in the composition root (`src/main.ts`) with `createDatabase(config.database.url)` from `@caselens/db`. It's injected into `buildApp`, which creates the feature services, and its `close()` is registered as a shutdown hook. Drizzle and `pg` are never imported in `apps/api`; only `@caselens/db` may import them.
