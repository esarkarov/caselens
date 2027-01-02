# Web feature: approvals

The page where `tier2` and `manager` decide requests above the requester's limit ([ADR 0013](../../../../../docs/adr/0013-actions-and-approvals.md)). The page only submits a decision; the server authorizes it and runs the action.

Public entry: `SignedInApprovalQueue` and `ApprovalsLoading` for the page, `useWaitingCount` for the navigation.

## How data flows

```text
API → mapper → repository → hook → component
```

| Folder          | Holds                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------ |
| `api/`          | `approvalsApi`: the HTTP requests, each answer checked against its contract                |
| `mappers/`      | From the server's shape to `ApprovalRequest`, and from an answer or an error to an outcome |
| `repositories/` | `approvalsRepository`: joins requests and mappers, and holds the steps of one decision     |
| `hooks/`        | Everything of TanStack Query, and the state of the page                                    |
| `models/`       | The feature's own types                                                                    |
| `utils/`        | Pure rules and the sentences that depend on them: `approval-policy`, `decision`, `queue`   |
| `constants/`    | Tables of words, the tabs, and the layout that a card, its panel and the skeleton share    |
| `ui/`           | One component per file                                                                     |
| `testing/`      | `createApprovalItem` (the server's shape) and `createApprovalRequest` (the same, mapped)   |

- **Reading:** `useApprovalsQueue` → `useApprovalsQuery` → `approvalsRepository.getApprovals`. It reads again every 10 seconds.
- **Counting:** `useWaitingCount` uses the same query and cache entry, and never polls. It leaves out the person's own requests; the count on the page includes them.
- **Deciding:** `DecisionControls` → `DecisionDialogs` → `useApprovalDecision` → `useSubmitDecisionMutation` → `approvalsRepository.submitDecision` → an outcome → `createDecisionMessage`. Then the queue is read again.

Only `api/`, `mappers/`, `repositories/` and `testing/` know the server's shape. `pnpm check:boundaries` and `pnpm lint` check the direction.

## Words used here

- **Standing:** what the signed-in person can do with a request.
- **Unconfirmed decision:** started, with its dialog open. **Decision in flight:** sent, without an answer.
- **Outcome:** what became of a decision. **Notice:** an outcome to announce, with its request.

## Where a change belongs

| Change                                               | File                                                                                      |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| A request or its address                             | `api/approvals-api.ts`                                                                    |
| A value of a request that depends only on its record | `mappers/approval-request-mapper.ts`                                                      |
| What a stored record, an error or a conflict means   | `mappers/decision-outcome-mapper.ts`                                                      |
| The steps of a decision                              | `repositories/approvals-repository.ts`                                                    |
| Who may approve, the limits, and why                 | `utils/approval-policy.ts`                                                                |
| Who gets which controls, and what an outcome implies | `utils/decision.ts`                                                                       |
| The order, the count, a tab, or a refused read       | `utils/queue.ts`                                                                          |
| A fixed sentence                                     | `constants/decision-words.ts`, `constants/queue-tabs.ts`                                  |
| A new part of a request                              | Its own `ui/request-<part>.tsx`, placed in `approval-card.tsx` and `request-skeleton.tsx` |

## What must never change

- **The server decides.** Roles, limits and expiry are used here only to choose what to show.
- **After a `409`,** the actions and the case are read past the cache. If a read fails, the answer is "can no longer be decided", never a success.
- **An unknown result** is a warning that asks the person to check first. It is never shown as done or as failed.
- **Text of the model is not shown.** A card has stored fields and the summary that the server wrote.
- **A first page is not the whole list:** it keeps the server's order, and a missing request is not taken as decided.

## Traps

The code has no comments, so these are the places where a simpler version would be wrong. A test protects each one unless it says otherwise.

- **`usePanelFocus`:** the effect has no dependency list, because only a look after every render notices that the focused element has gone.
- **`DecisionDialogs`:** Cancel stands first and takes the focus, so a held Enter key does not approve. Both dialogs stay mounted.
- **`QueueRefusal`:** the typed reason is shown after a `403` and not after a `401`, because the session has ended and the reason is private.
- **Live regions:** "Decision result" and "Queue" stay mounted, or a screen reader misses the change. `Notice` needs a new `id` for each message.
- **`useApprovalsQueue`:** TanStack Query forgets an error when a poll starts. The hook keeps it, so the same failure is announced once.
- **`useSubmitDecisionMutation`:** `retry: false`, because a decision is never repeated automatically; `networkMode: 'always'`, because it must not wait offline and go out later; `gcTime: 0` and the reset, because a typed reason must not stay in the cache.
- **`useApprovalDecision`:** the guard is a ref, because two clicks can come before React renders. It opens only after the queue was read again.
- **Dates stay ISO strings in the model,** because `Date` objects would count as changed at every poll.
- **`constants/request-layout.ts`:** the classes stay out of files with `'use client'`, from which a Server Component gets a reference and not the string. Today `requests-loading.tsx` has `'use client'`, so the skeleton would lose nothing yet. `tests/repo/src/client-constants.test.ts` protects this.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
