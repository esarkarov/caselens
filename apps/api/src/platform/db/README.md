# platform/db

Composition-root wiring for the database: creates the client exported by `@caselens/db` from `Config`, injects it into feature repositories, and registers its `close()` as a shutdown hook (see `ShutdownHook` in `src/server.ts`).

Not implemented in Phase 1 (no schema, no client). Drizzle is never imported here; only `@caselens/db` may import it.
