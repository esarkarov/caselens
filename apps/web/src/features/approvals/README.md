# Web feature: approvals

The queue where `tier2` and `manager` decide requests above the requester's limit ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). The UI only submits a decision; the server authorizes it and runs the action.

- `queries.ts` — the pending approvals, read every 10 seconds while the page is visible, the decision request, and the two reads that explain a `409`.
- `use-approval-decision.ts` — sends one decision at a time, announces the answer and reads the queue again.
- `decision-outcome.ts` — maps each answer to plain words. Only a record `executed` is shown as run.
- `refund-request.ts` — the order and amount of a stored refund.
- `components/` — the queue with its two dialogs, and a row. A row shows server-stored fields and the server-written summary, never text the model wrote.
- A decision answered `429` (P7-S2) is the `rate_limited` outcome: nothing was decided, and the wait comes from `Retry-After`.
- A decision whose CSRF token was refused (P7-S3) is the `not_verified` outcome: nothing was decided, and the person is asked to reload the page.
- A decision answered `502`, `503` or `504` (M0) is the `result_not_known` outcome: no decision route proves that nothing was written, so the person is asked to check before trying again. Times are in UTC (`shared/lib/utc-time.ts`).
- A decision answered `500` (M9) is the `server_error` outcome: "The server had an error, so the result is not known. Check the case before you try again."

- The waiting count (M11): `useWaitingCount(userId)`, exported for the sidebar, observes the same query key and fetcher as the queue without `refetchInterval`, so it never polls and shares the cache. `waiting-count.ts` leaves out the person's own requests, shows nothing at zero, while loading or after an error (even with an older answer cached), and says "N+" when the answer is only the first page (`nextCursor`), N being what that page holds for others. The API lists every pending request of the organization; who may decide one is checked only when deciding.
- M12a: `refund-request.ts` formats the amount with `shared/lib/money.ts`; its text is unchanged.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
