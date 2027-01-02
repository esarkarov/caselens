# Web feature: approvals

The page where `tier2` and `manager` decide requests above the requester's limit ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). The page only submits a decision; the server authorizes it and runs the action.

Public entry: `SignedInApprovalQueue` and `ApprovalsLoading` for the page, `useWaitingCount` for the navigation.

## Words used here

- **Approval request:** one action that waits for a decision, or that had one (`ApprovalItem` of the contract).
- **Standing:** what the signed-in person can do with a request.
- **Unconfirmed decision:** started, with its dialog open. **Decision in flight:** sent, without an answer.
- **Outcome:** what became of a decision. **Notice:** an outcome to announce, with its request.

## Folders

| Folder       | Holds                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------- |
| `api/`       | Requests and query options, the steps of one decision, and how a failed decision is classified |
| `hooks/`     | Polling, sending one decision at a time, the focus of the panel, the waiting count             |
| `models/`    | State types that several files share                                                           |
| `utils/`     | Rules, and the words for them, in separate files                                               |
| `ui/`        | The page, its list, and the parts of a request                                                 |
| `constants/` | The layout classes that the card, the panel and the skeleton share                             |
| `testing/`   | The builder of a valid request, for tests and stories                                          |

## Data flow

- **Reading:** `approvalsQuery` → `useApprovals` (every 10 seconds, as one `QueueReading`) → `ApprovalQueue` → `RequestList`, which calls `deriveQueueRows` (order and standing) → `ApprovalCard` and `DecisionPanel`.
- **Deciding:** `DecisionPanel` → `DecisionDialogs` → `useApprovalDecision` → `sendDecision` → an outcome from `outcome-rules.ts` → `createDecisionMessage` → the message. Then the queue is read again.
- **Counting:** `useWaitingCount` uses the query of the Waiting tab and never polls. It leaves out the person's own requests; the count on the page includes them.

## Where a change belongs

| Change                                                | File                                                                                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Who may approve, or which policy applies              | `utils/approver-rules.ts`                                                                                                    |
| Which controls a person gets, or what "withdrawn" is  | `utils/decision-rules.ts`                                                                                                    |
| What a stored record or a conflict means              | `utils/outcome-rules.ts`                                                                                                     |
| What a failed decision means                          | `api/decision-error.ts`                                                                                                      |
| What a refused read of the queue means                | `api/approvals.ts`                                                                                                           |
| The order, the count, or a request that left the list | `utils/queue-order.ts`, `utils/queue-rows.ts`                                                                                |
| A sentence about an outcome                           | `utils/outcome-words.ts`                                                                                                     |
| The announced message: its tone and what it joins     | `utils/decision-message.ts`                                                                                                  |
| A sentence or a label of the panel or a dialog        | `utils/decision-control-words.ts`                                                                                            |
| A sentence about the needed role or the limits        | `utils/approval-need.ts`                                                                                                     |
| A sentence of a tab or a count                        | `utils/queue-tabs.ts`, `utils/queue-words.ts`                                                                                |
| A new part of a request                               | Its own `ui/request-<part>.tsx` with `AuthoredPart`, placed in `approval-card.tsx`; its shape goes in `request-skeleton.tsx` |

A function that returns a sentence starts with `describe`, and one that returns a short label ends with `Label`. `describeDecisionControls` returns all words of the controls together. A rule returns a reason or a kind, never a sentence. `api/` and the decision hook use rules and no words.

## What must never change

- **The server decides.** Roles, limits and expiry are used here only to choose what to show.
- **One decision at a time, never sent again automatically.** The guard in `useApprovalDecision` opens only after the queue was read again.
- **After a `409`,** the actions and the case are read past the cache. If a read fails, the answer is "can no longer be decided", never a success.
- **An unknown result** (`isOutcomeUnknown`: no answer, `500`, `502` to `504`, a broken answer, an unexpected error) is a warning that asks the person to check first. It is never shown as done or as failed.
- **A typed reason is private.** It stays in memory until the next decision, and is not shown after a `401`.
- **Text of the model is not shown.** A card has stored fields and the summary that the server wrote.
- **The focus:** both dialogs and the live regions stay mounted, and the effect in `use-panel-focus.ts` has no dependency list, because it must look after every drawing.
- **A failed first read** is announced once, not at every poll.
- **A first page is not the whole list:** it keeps the server's order, and a missing request is not taken as decided.
- **The layout classes stay out of component files.** From a `'use client'` file, a Server Component gets a reference and not the string.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
