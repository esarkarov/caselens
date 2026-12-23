# Web feature: approvals

The queue where `tier2` and `manager` decide requests above the requester's limit ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). The UI only submits a decision; the server authorizes it and runs the action.

- `queries.ts` — the pending approvals, read every 10 seconds while the page is visible, the decision request, and the two reads that explain a `409`.
- `use-approval-decision.ts` — sends one decision at a time, announces the answer and reads the queue again.
- `decision-outcome.ts` — maps each answer to plain words. Only a record `executed` is shown as run.
- `refund-request.ts` — the order and amount of a stored refund.
- `components/` — the queue with its two dialogs, and a row. A row shows server-stored fields and the server-written summary, never text the model wrote.
- A decision answered `429` (P7-S2) is the `rate_limited` outcome: nothing was decided, and the wait comes from `Retry-After`.
- A decision whose CSRF token was refused (P7-S3) is the `not_verified` outcome: nothing was decided, and the person is asked to reload the page.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
