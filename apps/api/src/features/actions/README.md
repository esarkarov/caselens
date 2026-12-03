# Feature slice: actions

Action proposals, human approval and server-side execution via ActionExecutorPort.

Not implemented yet (target: Phase 6). Design: [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md).

Planned files (vertical slice):

- `index.ts` — the slice's only public surface (its service); other slices import nothing else
- `routes.ts` — Fastify routes under `/api/v1`
- `service.ts` — use cases; depends on ports, not on other slices' internals
- `repository.ts` — persistence through `@caselens/db`
- `*.test.ts` — colocated tests
