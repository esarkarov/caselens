# @caselens/api

Fastify HTTP API — the server half of the modular monolith.

| Path                             | Role                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `src/main.ts`                    | Process entry: load config, create logger, build app, listen, install signal/crash handlers                  |
| `src/app.ts`                     | `buildApp(deps)` — side-effect free; registers hooks, error handling and routes                              |
| `src/server.ts`                  | `startServer` and graceful shutdown (`ShutdownHook`s run in reverse order, bounded by `SHUTDOWN_TIMEOUT_MS`) |
| `src/platform/config`            | The **only** place that reads environment variables (Zod-validated, fail-fast)                               |
| `src/platform/logging`           | Pino logger, request-id generation, redaction                                                                |
| `src/platform/errors`            | Central error handler and the `{ error: { code, message, requestId } }` envelope                             |
| `src/platform/http`              | `GET /api/v1/health` (liveness)                                                                              |
| `src/platform/{auth,db,tracing}` | README-only placeholders                                                                                     |
| `src/features/*`                 | README-only vertical slices                                                                                  |

Scripts: `pnpm dev` (tsx watch), `pnpm build` (tsup → `dist/main.js`, workspace packages bundled), `pnpm start`, `pnpm test`, `pnpm typecheck`, `pnpm lint`.

Error envelope (spec 8.3 shape): `{ "error": { "code": "not_found", "message": "...", "requestId": "...", "issues": [...] } }`. Codes are stable lowercase strings; `issues` appears on validation failures. The codes are local for now and move to `@caselens/contracts` in Phase 2.
