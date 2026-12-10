# ADR 0013 — Phase 6 actions and approvals

- Status: Accepted (Phase 6 design, 2026-12-03; amended the same day). One point under _Not decided_ is still open. Nothing here is built. Builds on [ADR 0007](0007-phase-2-backend.md), [ADR 0008](0008-generative-ui-runtime.md) and [ADR 0011](0011-sse-gateway.md).

## Context

Phase 6 adds the first commands with external effects. The owner reviewed the Stage 1 [decision register](../architecture/architecture-decision-register.md) and decided the points below (D-08, D-14 to D-18, D-23, D-25).

## Decision

**Placement (D-08).** `actions` owns actions, approvals, the action registry, `decideAction`, the executor port and the mock executor. Agent interactions go in `runs`, the session log in `events`, audit reads in `audit`, usage in `usage`, and members in `organizations`, which writes `member` through a new `AuthPort` method and holds the last-admin guard.

**Idempotency (D-14).** `idempotencyKey` is a field of the request body, as PRD 8.3 lists it; no header. The key is unique per organization and session. The action row stores the requester and a hash of the request. A repeat by the same actor with the same hash returns the stored result; another actor or hash answers `409`; a repeat while the action is `executing` answers "in progress" without calling the executor. The replay lookup runs after the visibility check. The key given to the executor is the server-generated id of the action row (`actions.id`, not the registry's `action_id`), never the client's key.

**Execution (D-15).** The executor call runs between two transactions, never under the session lock. The first decides and writes `executing` with `attempt = 1`. The second records `executed` or `failed` only where the row is still `executing` at that attempt, appends `action.result`, patches the card and audits.

**Server-bound requests (D-23).** The request carries `idempotencyKey`, `surfaceId`, `elementId` and `args`, as PRD 8.3 lists them, plus `surfaceRev`, the surface revision the human saw. Case visibility is checked first; a hidden case answers `404`. `surfaceId` is resolved only inside the caller's session and organization: the server loads that session's stored surface, and an id it doesn't carry answers `404`. A `surfaceRev` mismatch answers `409`. `args` that differ from those of the stored element are rejected, and the server executes only the stored ones.

**Executor input.** The executor receives the organization, the validated stored arguments and the key above.

**Targets and effects (D-23).** Targets such as the order and the customer are resolved from the session's case, scoped by `organizationId`. The registry validates arguments against server data, and the effect summary is computed from the validated arguments; without one, approval is disabled.

**Approvals (D-17, D-23).** A requester can't approve their own request: the server compares the stored requester with the approver's principal. A decision is a conditional update under the session lock (`pending_approval` and `expires_at > now()`, database time). The approver is looked up by organization and approval id and must see the case. The requester is authorized again at execution. Limits come from the policy active at decision time; the audit row of the request stores the limits as they were at request time.

**Sweeps (D-15).** One sweep marks `pending_approval` rows past `expires_at` as `expired`. It reads across organizations under the [ADR 0007 amendment](0007-phase-2-backend.md#amendment-2026-12-03-visibility-confirmed-sweeps-and-operators). Expiry is enforced by the decision's condition, not by the sweep. A recovery sweep for stuck `executing` rows is deferred until an executor other than the mock exists.

**Approval queue (D-18).** The queue polls with TanStack Query. There is no organization-level stream.

**Origin (D-25).** Before actions ship, a mutating `/api` request without an `Origin` header is rejected ([ADR 0011 amendment](0011-sse-gateway.md#amendment-2026-12-03-lock-first-helper-and-requests-without-origin)). The CSRF token of PRD 9.1 stays in Phase 7.

**Case visibility (D-16).** As in ADR 0007, now confirmed.

## Not decided

- **Who reads audit, replay and usage.** D-16 covers cases only. PRD 3.5 gives tier 2 "Team", for which no data model exists, and PRD 8.3 limits `GET /audit` to managers and admins.

## Departures from the PRD

- PRD 8.2 lists no `executing` status.
- PRD 8.2 makes the key unique per session; the constraint here adds the organization.
- PRD 4.3 says a failed action's key can be retried safely; here a repeat returns the stored result, as PRD 8.3 says.
- PRD 8.3 lists no `surfaceRev` in the action request.
- PRD 9.2 limits the executor to the validated arguments and an idempotency key; here it also receives the organization, so that an executor acts for one tenant.

## Consequences

- Without the recovery sweep, an action left `executing` by a crash or a failed second transaction stays there, and its repeats answer "in progress". This is acceptable only while the executor is a mock.
- No export of `contracts`, `catalog` or `renderer` is approved by this record. Phase 6 additions go through the [ADR 0008 review](0008-generative-ui-runtime.md#additive-exports-review-step) first.
- Nothing enforces these rules yet. They arrive with the actions slice and its tests ([roadmap](../architecture/architecture-migration-roadmap.md), M-10 and M-13).

## Amendment (2026-12-03): request fields and executor input decided

The owner decided both points and had them moved from _Not decided_ into _Decision_ and _Departures from the PRD_, an in-place edit of the text first committed in `79143bc`.
This replaces the register's D-23 proposal to send neither `surfaceId` nor `args`.

## Status note (2026-12-04)

- Enforced: _Origin (D-25)_, by M-13 (`532639b` `fix: reject mutating requests without an origin`); its CSRF token stays in Phase 7. _Case visibility (D-16)_ is enforced for cases, as in ADR 0007.
- Not enforced, because the actions slice is not built: _Placement (D-08)_, _Idempotency (D-14)_, _Execution (D-15)_, _Server-bound requests (D-23)_, _Executor input_, _Targets and effects (D-23)_, _Approvals (D-17, D-23)_, _Sweeps (D-15)_ and _Approval queue (D-18)_.

## Amendment (2026-12-10): Phase 6 Step 1 decisions and Gate A

The owner decided the questions raised by the Phase 6 audit. Nothing here is built, and nothing enforces it yet: each rule arrives with the tests of the slice that builds it ([slice plan](../architecture/architecture-migration-roadmap.md#phase-6-slices)).

### Readers

This closes the point under _Not decided_.

| What                             | Who                                                      |
| -------------------------------- | -------------------------------------------------------- |
| Replay (the session log)         | `manager`; `tier1` and `tier2` for cases they can see    |
| Audit entries of one case        | The same as replay                                       |
| The organization-wide audit list | `manager` and `admin`                                    |
| Usage                            | `tier1` and `tier2` their own; `manager` and `admin` all |

`admin` never sees case content, in the audit list included, and is refused replay.

### Requests

- **Repeating an action.** An identical action (same session, action and arguments) is refused while one is `executing`, `pending_approval` or `executed`. After `rejected`, `expired`, `denied` or `failed` it is allowed again, as a new action row. The idempotency rule under _Idempotency (D-14)_ is unchanged.
- **Refund limit.** It is cumulative per order: the `executed`, `executing` and unexpired pending refunds plus the new one are held to the role limit and to the order total. Refunds in fixture history don't count.
- **Which card offers what.** `sendReply` and `addNote` are accepted only from a `DraftEditor`: channel `note` with `addNote`, `email` or `chat` with `sendReply`. The server refuses other offers.
- **Closed cases.** A new action request on a closed case answers `409`. A repeat of a stored key still returns the stored result. Runs are not restricted, and a `resolved` case is not closed. The PRD does not say that a refund may follow a close.

### Execution and approval

- **Executor outcome.** Done records `executed`. Definitely no effect records `failed`. Unknown, a throw or a timeout included, leaves the row `executing`, so it still blocks an identical action and counts toward the refund sum. This refines _Execution (D-15)_.
- **Expiry** is tested with `statement_timestamp()`, not `now()`, which is the start of the transaction. This replaces `now()` under _Approvals (D-17, D-23)_.
- **Requester reject.** A reason is required. The rejection and the feedback run commit together; while a run is active the request answers `409` and nothing is saved.
- **Approver reject.** It starts no run. The next run in the session is told, as untrusted data.
- **Approval lifetime** is a column of the organization settings, 24 hours by default, with no export and no screen.
- **Expiry audit row.** Its actor is the system, so `audit_log.actor_user_id` becomes nullable.

### Audit of refusals

- **An audit row:** a denial on a stored offer, which also records an action row; an offer that does not exist on a visible session (unknown surface or element, differing arguments, a replay that does not match); a refused approval; a requester who is no longer authorized at execution.
- **Logged only:** an invalid request, no session, a refused origin, an `admin` on a case route, a hidden or foreign `404`, a stale `surfaceRev`, a decision on an approval that is not pending.
- Refusals that record no action row write one audit row per actor, offer and reason. A denied action requested again with a new key is a new action row with its own audit row.
- Rate limits stay in Phase 7, and so does the sign-in audit of PRD 9.4.

### Screens and members

- **Draft editing** stays: edit, request a revision, send the new draft. Edited text is never sent directly.
- **Retry** covers `interrupted` runs only, as in [ADR 0011](0011-sse-gateway.md). The fallback notice is reworded to match.
- **Members:** the four roles only; no invitation or removal; nobody changes their own role; the last `admin` is protected (`409`); a change takes effect on the next request; pending approvals are checked again at execution.
- **Journeys:** withholding sensitive fields (journey 3) is scripted in the fake agent with an eval case. There is no sensitivity model, no case change and no new fixture data.
- **Freshness:** the approval queue polls every 10 seconds while visible; the workspace reads the snapshot every 5 seconds while an action is pending or executing.
- **Assignee filter:** an "assigned to me" toggle, so member names stay with `admin`.
- **Auth mount:** only `POST /api/v1/auth/sign-in/email` and `POST /api/v1/auth/sign-out` stay open, before any other slice ([ADR 0007](0007-phase-2-backend.md#status-note-2026-12-10)).

### Departures from the PRD

- PRD 8.3 allows a retry of an interrupted or failed run; only an interrupted one can be retried.
- PRD 3.5 and 8.3 give `admin` the replay; it is refused.
- PRD 3.2 lists edit-then-reapprove proposals as post-MVP; the MVP offers edit, revision, send, because 3.3 and 10.1 require draft editing.
- PRD 3.5 gives `tier2` the "Team" audit and usage; there is no team model, so replay and audit follow case visibility and usage is their own.

### Gate A approval

Approved by the owner on 2026-12-10 under the [ADR 0008 review](0008-generative-ui-runtime.md#additive-exports-review-step). All additions are to `contracts`; `catalog` is unchanged and `renderer` gets no new export. Each slice adds only its part.

| Slice | Export                                                                                   | Shape                                                                                                                                                                                                                                                                     |
| ----- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S3    | `ID_PREFIXES.actionRecord`, `ActionRecordId`                                             | prefix `act`                                                                                                                                                                                                                                                              |
| S3    | `ActionStatus`                                                                           | `executing`, `pending_approval`, `executed`, `denied`, `rejected`, `expired`, `failed`                                                                                                                                                                                    |
| S3    | `ACTION_ARGS`                                                                            | strict, no transforms: `issueRefund` `{orderId, amountMinor > 0, currency}`; `sendReply` `{body ≤ 4000}`; `escalateCase` `{reason ≤ 600}`; `addNote` `{body ≤ 4000}`                                                                                                      |
| S3    | `DenialReason`                                                                           | `invalid_arguments`, `unsupported_offer`, `unknown_target`, `currency_mismatch`, `exceeds_refundable`, `exceeds_every_limit`, `requester_not_authorized`                                                                                                                  |
| S3    | `PersonRef`                                                                              | `{userId, name}`                                                                                                                                                                                                                                                          |
| S3    | `ActionRequest`                                                                          | strict `{idempotencyKey, surfaceId, elementId, args, surfaceRev}`                                                                                                                                                                                                         |
| S3    | `ActionRecord`                                                                           | `{id, sessionId, elementId, actionId, args, status, summary, requestedBy, createdAt, executedAt, denialReason, decisionReason, approval}`; no key, hash, attempt or raw result. `approval`: `{id, requiredRole, status, expiresAt, decidedBy, decidedAt, reason}` or null |
| S3    | `ActionResponse`                                                                         | `{action}`                                                                                                                                                                                                                                                                |
| S3    | `ActionOffer`                                                                            | `{elementId, actionId, args, summary, requiredRole, blocked}`; `blocked` is a `DenialReason`, `already_requested` or null                                                                                                                                                 |
| S3    | `SessionActionsResponse`                                                                 | `{surfaceRev, offers, actions}`                                                                                                                                                                                                                                           |
| S3    | `ErrorCode` member `action_denied`                                                       | status `403`                                                                                                                                                                                                                                                              |
| S3    | event `action.result`                                                                    | strict `{actionRecordId, elementId, actionId, status}`                                                                                                                                                                                                                    |
| S4    | `ID_PREFIXES.approval`, `ApprovalId`                                                     | prefix `apr`                                                                                                                                                                                                                                                              |
| S4    | `ApprovalStatus`                                                                         | `pending`, `approved`, `rejected`, `expired`                                                                                                                                                                                                                              |
| S4    | event `approval.updated`                                                                 | strict `{approvalId, actionRecordId, status}`                                                                                                                                                                                                                             |
| S4    | `ListApprovalsQuery`, `ApprovalItem`, `ListApprovalsResponse`                            | page query with `status`, default `pending`; `{caseId, caseRef, action}`; a page of them                                                                                                                                                                                  |
| S4    | `ApprovalParams`, `ApprovalDecisionRequest`                                              | `{approvalId}`; `approve` with an optional reason, `reject` with a required one, `≤ 500`                                                                                                                                                                                  |
| S9    | `LogQuery`, `LogEntry`, `LogResponse`                                                    | `{after, limit ≤ 200}`; a sequenced event with `createdAt`; `{entries, nextAfter}`                                                                                                                                                                                        |
| S9    | `ListAuditQuery`, `AuditEntry`, `ListAuditResponse`                                      | filters `type`, `actor`, `sessionId`, `from`, `to`; `{id, createdAt, type, actor, subjectType, subjectId, sessionId, caseId, requestId, details}`, `details` projected per type                                                                                           |
| S10   | `UsageQuery`, `UsageRow`, `UsageResponse`                                                | `from`, `to`; `{userId, name, day, runs, inputTokens, outputTokens, costMicros}`                                                                                                                                                                                          |
| S10   | `Member`, `ListMembersResponse`, `MemberParams`, `UpdateMemberRequest`, `MemberResponse` | `{id, userId, name, email, role}`; the update is a strict `{role}`                                                                                                                                                                                                        |

Reused: `Interaction`, `StartRunResponse` (the answer to an interaction), `SessionParams`, the paging helpers, `SequencedEvent` and the existing error codes.

Consumer search for the new union and enum members: `packages/renderer/src/sequencer.ts` handles every event type and `packages/contracts/src/events.test.ts` lists them exactly; both change with the events. No consumer found handles `ErrorCode` or the id prefixes exhaustively.

Statuses: `404` for a hidden or foreign session or approval and an unknown surface or element; `400 validation_failed` for differing arguments or bad input; `409 conflict` for a stale `surfaceRev`, a key reused by another actor or request, a blocked repeat, a closed case, an approval that is expired or decided, an active run, a change of one's own role or of the last `admin`; `403 action_denied` for a refusal by rules or limits, self-approval or a low approver limit; `403 forbidden` for a role that may not use the route; `200` when settled and `202` while pending or executing; `200` with the record `denied` when an approval finds that the requester or the rules no longer allow the action.

### Not decided

- The decision on an approval whose case closed after the request. Nothing in the product closes a case today.
- Whether a refusal on a closed case writes an audit row.

## Amendment (2026-12-10): Gate A list approved, with `case_closed`

The owner approved the list under _Gate A approval_ as written, plus `case_closed` as a value of `ActionOffer.blocked` (S3); the export snapshots of `contracts` and `renderer` committed with slice S2 are the pre-Phase 6 baseline, and each slice adds its exports with a snapshot update the owner commits.

## Amendment (2026-12-10): slice S3 built, executor outcomes and what is enforced

The owner approved S3 and the decisions below on 2026-12-10. Code: `apps/api/src/features/actions`; tests: `actions.int.test.ts`, the response-shape suite and the colocated rule tests.

### Executor

- The port (`executor.ts`) receives the organization, the validated stored arguments and the action row's id as its key, never the client's key. The only implementation is a mock that always reports done.
- **Outcomes.** Done records `executed` and answers `200`. Definitely no effect records `failed` and answers `200`. Unknown, a throw included, leaves the row `executing` and answers `202`; the row then blocks an identical action and counts toward the refund sum. No recovery sweep exists.
- **The two transactions.** The first decides and writes the row. The executor runs outside both. The second writes only `WHERE status = 'executing' AND attempt = n`, appends `action.result`, patches the card and audits; a second recorder of the same row writes nothing.
- **The card.** It is replaced by a server-written `Text` only on `executed`, and only if it still shows the offer. A failed card stays, so the definite failure can be retried. A patch that fails is logged, and the result is kept.

### Enforced now

- The request check order of _Server-bound requests (D-23)_. The stored arguments are compared by a canonical SHA-256, and only they are executed.
- Idempotency per organization, session and key: a replay by another actor or with another request hash answers `409`.
- The repeat rule (`actions_one_live_offer_uq`), the closed-case `409` and the card-to-action rule.
- Cumulative refunds per order under the order lock ([ADR 0011 amendment](0011-sse-gateway.md#amendment-2026-12-10-order-lock-for-refunds)).
- The audit of refusals.

### Audit types

| Type                               | When                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `action.requested`                 | The action is accepted for execution.                                                                                                      |
| `action.executed`, `action.failed` | The second transaction records the outcome.                                                                                                |
| `action.denied`                    | Every denial; each one also records an action row.                                                                                         |
| `approval.requested`               | The action needs approval. Its details hold the required role, the committed refund sum and the policy version and limits at request time. |
| `action.not_offered`               | Reasons `unknown_surface`, `unknown_element`, `differing_arguments` or `replay_mismatch`. One row per actor, subject and reason.           |

### Departures and interim states (owner-approved)

- **Refund currency.** It is checked against the currency of the case's order, not "the currency of the organization": no organization currency exists. Policy limits are still compared in minor units.
- **`approval` stays `null`.** A `pending_approval` action has no approval in S3; S4 adds the approvals table and swaps in the exported approval schemas.
- **Where `action.result` lives.** It is added to `EVENT_PAYLOADS` and `ServerEvent`. `EVENT_ROUTES` lists interaction routes and is unchanged.

### Known limits

- Two identical refusals at the same moment can write two audit rows; the once-per-reason check is not atomic. Rate limits stay in Phase 7.
- Approvals, expiry, requester rejection, interactions and the web actions panel are S4 to S6.

## Amendment (2026-12-10): slice S4 built, approvals and expiry

Built from the design above; awaiting the owner's review of the change. Code: `apps/api/src/features/actions` (`approvals.ts`, `approval-repository.ts`, `records.ts`), `AuthPort.findMember`, migrations `0004_approvals` and `0005_pending_approvals`; tests: `approvals.int.test.ts`, `expiry-sweep.test.ts`, the response-shape suite, the migration suite and the colocated rule tests. The S4 rows of _Gate A approval_ are added to `contracts`, and `ActionRecord.approval` now uses `ApprovalId` and `ApprovalStatus`; the interim `approval: null` under _Departures and interim states_ of the S3 amendment ends.

### Enforced now

- **One approval per action** (`approvals_organization_action_uq`), opened in the request transaction with `expires_at = statement_timestamp()` plus the organization's `approval_ttl_ms`, 24 hours by default.
- **Routes.** `GET /api/v1/approvals` (oldest first, `status` defaulting to `pending`) and `POST /api/v1/approvals/:approvalId/decision`, for `tier2` and `manager`; `tier1` and `admin` get `403 forbidden`. A missing, foreign or hidden approval answers the same `404`.
- **Self-approval.** The stored requester is compared with the approver's principal, so a requester promoted since the request is still refused (`403 action_denied`, `self_approval`).
- **The decision** is one conditional update under the session lock: the approval only while `pending` and `expires_at > statement_timestamp()`, then the action only while `pending_approval`. A second decider or a decision after `expires_at`, swept or not, answers `409` and is logged only.
- **The approver's limit.** Under the order lock, the committed refund sum of the order (this action excluded) plus this refund is held to the approver's limit in the active policy; above it, `403 action_denied` (`approver_limit`).
- **The requester at execution.** On approve, the requester's current role is read through `AuthPort.findMember` and their visibility of the case checked again; `decideAction` then runs with that role and the active policy. A requester who left, lost every product role or can no longer see the case is `requester_not_authorized`, which answers `200` with the record `denied`. Otherwise the shared S3 executor path runs.
- **Expiry sweep.** See the [ADR 0007 status note](0007-phase-2-backend.md#status-note-2026-12-10-the-approval-expiry-sweep-is-built).
- **Events and audit.** Every transition appends `approval.updated` in its transaction. Audit types `approval.approved` (with the committed sum and the policy at decision time), `approval.rejected`, `approval.expired` (actor `null`, request id `approval-expiry`), `approval.refused` (once per actor, approval and reason) and `action.rejected` (`by: requester`). A denial at approval also writes `action.denied` with `stage: approval`.

### Decisions as built

- **Pending actions from S3.** Migration `0005` gives every action left `pending_approval` an approval: the required role from its `approval.requested` audit row (`manager` when that row says anything other than `tier2`), `expires_at` = the action's creation time plus the lifetime. Those already past it are expired by the first sweep.
- **Denied at approval.** The approval records `approved` (the approver said yes) and the action `denied`, with the reason.
- **The approver's limit** applies to reject as well as approve, so an approver can't decide a refund above their limit either way.
- **The queue** shows every approval of the organization in that status, not only those within the caller's limit.
- **A case closed after the request** answers `409`, logged only, for both decisions. This settles the first point under _Not decided_ of the Phase 6 Step 1 amendment for now; nothing in the product closes a case yet.
- **Requester reject.** Only the transition is built: `rejectOwnRequest` runs inside a caller's locked transaction, checks the requester, stores the reason on the action and audits. Its route, the active-run `409` and the feedback run are S5.
- **Approver reject** records the rows only. Telling the next run needs the decided-actions read of S5.

### Departures

- The approval lifetime is read before the request transaction, as are the requester's role, the order and the policy before a decision; the decision itself is held by the conditional update and the order lock.
- The `approval.requested` audit details are unchanged from S3.

### Known limits

- An approval past `expires_at` that the sweep has not reached yet still counts toward the order's refund sum and still blocks an identical request, for up to one sweep interval (60 seconds).
- The sweep's restriction rests on call sites and a text guard, as for the stale-run reaper.
- No web screen yet (S8). A recovery sweep for rows left `executing` is still deferred.
