# Web feature: approvals

The page where `tier2` and `manager` decide requests above the requester's limit ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). The UI only submits a decision; the server authorizes it and runs the action.

- `api/approvals.ts` — the query of one status, the decision request, and the two reads that explain a `409`. `hooks/use-approvals.ts` reads the query every 10 seconds while the page is visible, and keeps a failed first read as `failure` during the next polls, so that it is announced once.
- `api/send-decision.ts` — one decision, from the request to its outcome. After a `409` it reads the actions and the case past the cache to say what happened. It gets its requests, the error reader and the clock passed in.
- `hooks/use-approval-decision.ts` — supplies the real requests, sends one decision at a time, announces the answer and reads the queue again. After an unexpected error it says that the result is not known, reads the queue again, passes the error on and is free for another decision: the server decides a request only once.
- `models/decision-outcome.ts` — what became of a decision. `api/decision-error.ts` reads it from a failed request, and `utils/explain-decision.ts` has the plain words. Only a record `executed` is shown as run. `describeResult` uses the same words for a decided request.
- `utils/outcome-rules.ts` — what a stored record means for a decision, what happened after a `409`, which outcomes end a request and which are not known. No words, so `api/` and the decision hook depend only on rules.
- `utils/decision-feedback.ts` — the message for a decision: its tone, its words with the summary of the request, and the room for the likely answer while it is sent.
- `models/decision-notice.ts` and `models/decision-in-flight.ts` — the last answer to announce with its typed reason, and the decision on its way.
- A reason typed for a rejection stays below the answer, read-only, until the next decision, unless the server recorded the rejection. `describeTypedReason` says whether it was not saved or whether that is not known. It is kept in memory only.
- `utils/refund-request.ts` — reads the order, the amount in minor units and the currency of a stored refund. The amount is formatted with `shared/utils/money.ts` only where it is shown.
- `utils/queue-tabs.ts` — the four tabs (M14): status, words when empty, and the address of each.
- `utils/approval-need.ts` (M14) — the sentences that say why a request needs approval and who can give it. The needed role is the stored one. The limits come from the active policy, and are left out when they can't be read or when that policy is newer than the request. The earlier refunds come from the server.
- `utils/approver-rules.ts` — which roles may approve, which role stands below the needed one, and which policy version a request was made under. No words.
- `utils/decision-rules.ts` — which controls this person gets: both, Reject only (below the needed role), none on their own request, or none because it was decided or expired. For convenience only. Also whether an approval has expired or is decided. It returns reasons and no words.
- `models/decision-standing.ts` and `models/signed-in-person.ts` — the result of that rule, and the person it is for.
- `utils/decision-words.ts` (M14) — the verbs, titles and sentences for each kind of action, and the sentence for each reason why a request can't be decided.
- `testing/approval-request.ts` — builds a valid request for tests.
- `utils/queue-order.ts` and `utils/queue-words.ts` — the order of the listed requests, and the sentence that counts them.
- `models/asked-decision.ts` — the decision a person started and has not confirmed.
- `constants/request-layout.ts` — the layout classes that the card, its panel and the skeleton share. They are not in a component file, because a Server Component that imports a string from a `'use client'` file gets a client reference.
- `ui/` — `approvals-for-me.tsx` (gives the queue the signed-in person), `approval-queue.tsx` (tabs, both queries, the decision, refusals and where the focus goes), `request-list.tsx` (the requests of one tab, or why they are not there yet), `decision-dialogs.tsx` (the two dialogs; always mounted, so that a dismissal can return the focus), `approval-card.tsx` (one request in three parts, each with its author: `request-effect.tsx`, `request-policy.tsx` and `request-details.tsx`), `authored-part.tsx`, `decision-panel.tsx` (one private component for each kind of standing) and `case-link.tsx`. A card shows server-stored fields and the server-written summary, never text the model wrote.
- `ApprovalQueue` gets the signed-in person as a prop, from `ApprovalsForMe`, which the page imports.
- The soonest expiry comes first in Waiting when the whole list is loaded. With more than one page the server's order, oldest first, stays.
- A decision answered `429` (P7-S2) is the `rate_limited` outcome: nothing was decided, and the wait comes from `Retry-After`.
- A decision whose CSRF token was refused (P7-S3) is the `not_verified` outcome: nothing was decided, and the person is asked to reload the page.
- A decision answered `502`, `503` or `504` (M0) is the `result_not_known` outcome: no decision route proves that nothing was written, so the person is asked to check before trying again. Times are in UTC (`shared/utils/utc-time.ts`).
- A decision answered `500` (M9), or with a body that breaks the contract, is the `server_error` outcome: "The server had an error, so the result is not known. Check the case before you try again."

- The waiting count (M11): `useWaitingCount(userId)`, exported for the sidebar and the phone's menu button, observes the same query key and fetcher as the Waiting tab without `refetchInterval`, so it never polls and shares the cache. `utils/waiting-count.ts` leaves out the person's own requests, shows nothing at zero, while loading or after an error (even with an older answer cached), and says "N+" when the answer is only the first page (`nextCursor`), N being what that page holds for others. The API lists every pending request of the organization; who may decide one is checked only when deciding.
- U1 (2027-01-01): `ui/request-skeleton.tsx` is one request while the queue loads, with the decision panel only in Waiting; `ui/requests-loading.tsx` puts the line "Loading requests…" above it; `ui/approvals-loading.tsx` is the same for the page before React runs. The button of the decision that is being sent says "Approving…" or "Rejecting…". An outcome that is not known (`isOutcomeUnknown`) is a warning, not an error, and a request that somebody else decided is information. While a decision is sent, one quiet line names the request and keeps the place of the answer. Each empty tab has a short line (`empty`) and what will appear (`appears`) in `utils/queue-tabs.ts`. Polling shows nothing.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
