# Feature slice: actions

Action proposals, human approval and server-side execution via ActionExecutorPort.

Design: [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md). Built so far, as pure functions with colocated tests and no route or caller yet:

- `registry.ts` — reads the offer of a stored `ApprovalCard` or `DraftEditor`, refuses offers a card may not make (a reply or note only from a draft editor of the matching channel), parses the arguments strictly, checks a refund against the case's order and currency, and writes the effect summary.
- `decide-action.ts` — `decideAction`: `blocked` on a closed case, `denied` with a `DenialReason`, `pending_approval` with the lowest approver role, or `execute`. Refunds are cumulative per order against the role limit and the order total.

Planned files (vertical slice):

- `index.ts` — the slice's only public surface (its service); other slices import nothing else
- `routes.ts` — Fastify routes under `/api/v1`
- `service.ts` — use cases; depends on ports, not on other slices' internals
- `repository.ts` — persistence through `@caselens/db`
- `*.test.ts` — colocated tests
