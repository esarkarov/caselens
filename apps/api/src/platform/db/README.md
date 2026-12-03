# platform/db

No code. The database handle is built in the composition root (`src/main.ts`) with `createDatabase(config.database.url)` from `@caselens/db`. It's passed to `createAgentRuntime` (`src/runtime.ts`), which creates the feature services, and to `buildApp`; its `close()` is registered as a shutdown hook. Drizzle and `pg` are never imported in `apps/api`; only `@caselens/db` may import them.
