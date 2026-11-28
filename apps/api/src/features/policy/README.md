# Feature slice: policy

Policy clauses and citations behind PolicyPort.

Not implemented in Phase 1 (target: Phase 4).

Planned files (vertical slice):

- `index.ts` — the slice's only public surface (its service); other slices import nothing else
- `routes.ts` — Fastify routes under `/api/v1`
- `service.ts` — use cases; depends on ports, not on other slices' internals
- `repository.ts` — persistence through `@caselens/db`
- `schema.ts` — request/response schemas derived from `@caselens/contracts`
- `*.test.ts` — colocated tests
