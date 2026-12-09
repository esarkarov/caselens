# Feature slice: actions

Action requests on a session's stored surface, decided by rules and limits and executed by the server through `ActionExecutorPort`. Design: [ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md), with its 2026-12-10 amendments.

- `routes.ts` — `POST /api/v1/sessions/:id/actions` (`ActionRequest` → `ActionResponse`; `200` settled, `202` pending or executing, `403 action_denied`, `409`, `404`, `400`) and `GET /api/v1/sessions/:id/actions` (`SessionActionsResponse`: the offers of the stored surface with summary, required role and block reason, and the newest 50 records).
- `service.ts` — the request: visibility, replay by key (same actor and request hash only), closed case, surface, revision, offer, stored arguments; then the first transaction (`sessions.inLockedTransaction`, then the order lock for a refund, the committed refund sum, `decideAction`, the row and its audit); the executor outside any transaction; then `settle`, the second transaction, which writes only while the row is `executing` at its attempt, appends `action.result`, patches the card on success and audits.
- `repository.ts` — the `actions` queries, every one scoped by `organizationId`, the advisory order lock and the conditional settle.
- `registry.ts` — reads the offer of a stored `ApprovalCard` or `DraftEditor`, refuses offers a card may not make (a reply or note only from a draft editor of the matching channel), parses the arguments strictly, checks a refund against the case's order and currency, and writes the effect summary.
- `decide-action.ts` — `decideAction`: `blocked` on a closed case, `denied` with a `DenialReason`, `pending_approval` with the lowest approver role, or `execute`. Refunds are cumulative per order against the role limit and the order total.
- `executor.ts` — the port (organization, validated arguments, the action row's id as the key) with the outcomes done, failed and unknown, and the mock used today.

Not built yet: approvals and expiry (S4), requester rejection (S5), the web actions panel (S6), a recovery sweep for rows left `executing`.
