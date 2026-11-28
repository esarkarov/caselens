# Feature slice: actions

Action proposals, human approval and server-side execution via ActionExecutorPort.

Not implemented in Phase 1 (target: Phase 5).

Planned files (vertical slice):

- `index.ts` — the slice's only public surface (its service); other slices import nothing else
- `routes.ts` — Fastify routes under `/api/v1`
- `service.ts` — use cases; depends on ports, not on other slices' internals
- `repository.ts` — persistence through `@caselens/db`
- `schema.ts` — request/response schemas derived from `@caselens/contracts`
- `*.test.ts` — colocated tests
