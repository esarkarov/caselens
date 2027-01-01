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

## Amendment (2026-12-10): slice S5 built, interactions and the requester reject

Built from the design above; awaiting the owner's review of the change. Code: `apps/api/src/features/runs` (`interactions.ts`, `service.ts`, `routes.ts`), `apps/api/src/features/actions` (`approvals.ts`, `records.ts`, `repository.ts`), `platform/hashing` (`canonicalJson`), migration `0006_messages_interaction`, and the labeled data blocks of `packages/agent` ([ADR 0010 amendment](0010-agent-integration.md#amendment-2026-12-10-labeled-data-blocks-in-the-session-input)). Tests: `interactions.int.test.ts`, `approvals.int.test.ts`, the response-shape and migration suites, `runs/interactions.test.ts`, `runs/reaper.test.ts` and the agent's `prompts.test.ts` and `sdk-runner.test.ts`. No export of `contracts`, `catalog` or `renderer` was added.

### Enforced now

- **M-4.** The run routes receive only `startRun`, `startInteraction`, `cancelRun` and `retryRun` by type. The stale-run sweep is `reapAll()`, called only by the reaper timer, and `reapInOrganization(organizationId)`; no call without an explicit scope remains ([ADR 0007 status note](0007-phase-2-backend.md#status-note-2026-12-10-m-4-complete-the-sweep-scope-is-explicit)). `Session` and `RunSummary` are the `contracts` types extended with the row fields they add (D-20).
- **`POST /api/v1/sessions/:id/interactions`.** The body is the existing `Interaction`; the answer is `StartRunResponse`, `202` for a new run and `200` for a replay. In order: the session must be visible (hidden or foreign `404`, `admin` `403`); a repeated `clientEventId` returns the stored run, as a repeated `clientMsgId` does for a message; the stored surface (`404`), its revision (`409`), the element (`404`); the event must be one the catalog declares for that component with the `agent` route, and the payload must be what the stored props accept (`400 validation_failed`); an active run answers `409` and nothing is stored; then the run starts through the same admission, transaction, budgets and fencing as a message.
- **Model input.** Interaction values are never message `content`. The content is a fixed server sentence per event ("The reviewer submitted a form.", and so on); the values are stored in `messages.interaction` (`jsonb`, at most 65,536 bytes by a check constraint, at most 16,000 characters by the service) and reach the model only in an `interaction` data block. A retry rebuilds the same block from the stored message, serialised with sorted keys, because `jsonb` does not keep key order.
- **Requester reject (decision 10).** It is the `reject` event of the `ApprovalCard` that offered the request, sent to the interactions route with `{ actionId, reason }`; the reason is required (1 to 500 characters after trimming). The server finds the request pending for that card's offer and compares its stored requester with the principal, never a request field: anyone else gets `403` and an `approval.refused` audit row (`not_requester`), once per actor, approval and reason. Nothing pending answers `409`; a closed case answers `409` and is only logged; a hidden or foreign session answers `404`. Under the session lock, an active run answers `409`; otherwise `rejectOwnRequest` (action `rejected` with the reason, approval `rejected`, `approval.updated`, audit `action.rejected`) and the feedback run commit in one transaction, so either both are saved or neither.
- **Approver reject (decision 11).** It starts no run. Every later run of the session is given the session's five most recent rejections, newest first, as `decision_note` data blocks: the action and its server-written summary, whether the approver or the requester rejected it, that person's name and current role, the decision time and, for a requester's rejection, the reason. All of it is read from the `actions`, `approvals` and `user` rows, scoped by organization and session, never from the model.

### Change of a judgment call: who may reject

_Decisions as built_ of the S4 amendment applied the approver's limit to reject as well as approve, so a `tier2` approver below the limit could neither approve nor reject an item the queue shows them. The owner changed this: the limit applies to approve only, and any approver (`tier2` or `manager`) who can see the case may reject. Self-approval is still refused for both decisions, so a requester cannot reject through the approver route (`403 action_denied`, `self_approval`) and uses the requester reject above. The S4 test that encoded the old rule now covers approve only, and two tests cover the new rule.

### Departures and judgment calls

- **The requester's reject has no route of its own.** The Phase 6 Step 1 report places it on the interactions route as the card's agent-routed `reject` (G6, G14, the status table), which needs no `contracts` export. The renderer still sends `{ actionId }` without a reason, so its reject answers `400` until S6 adds the reason field.
- **A reject with nothing pending answers `409`.** Declining a proposal that was never requested, or one already decided, records nothing. A rejection is a decision on a request.
- **Interaction replay follows the message pattern.** A repeated `clientEventId` returns the stored run whoever sends it and whatever it carries; the Step 1 report's `409` for another actor or payload is built for neither messages nor interactions. Messages and interactions share the `messages_session_client_msg_uq` key space.
- **"The next run is told"** is built as every later run being given the five most recent rejections, so a run that follows one which was not told still is; a retry reads them again.
- **The role in a decision note** is the person's role when the run starts. The role at decision time is not stored.
- **A stale revision answers `409`,** as listed in the Step 1 status table, though the S5 task's check order does not name it.

### Known limits

- The active-run check of the requester reject is backed by `runs_one_active_per_session_uq` in the same transaction. Removing the explicit check alone still saves nothing; the test fails only when the rejection is moved out of the run's transaction.
- The requester comparison runs twice: before the transaction, audited, and again in `rejectOwnRequest` under the lock. Without the first, a non-requester still gets `403`, but no audit row.
- A `rowSelect` index is bounded (at most 100,000) but not checked against the dataset's row count.
- A form whose values exceed 16,000 characters as JSON answers `400`; twelve 2,000-character fields can.
- The system prompt still tells the model not to use `ApprovalCard`, `DraftEditor` or `Form`, so with a real model, interactions come only from surfaces published some other way until S7.
- The fallback notice still says "You can retry the run" (`packages/catalog/src/fallback.ts`, line 57). `catalog` was out of scope for S5; the proposed wording waits for the Gate A review.
- Found, not changed: `platform/hashing` sorts object keys with `localeCompare`, so `hashJson`, and the stored argument and request hashes, depend on the process locale.

**Status (2026-12-11):** committed as `f268359`, `15011ce`, `e4008ff`, `1cf99c7` and `e66de05`. A follow-up sorts the keys in `platform/hashing` by UTF-16 code unit, so the locale limit above no longer holds; hashes of objects whose keys are all lower-case ASCII letters are unchanged.

## Amendment (2026-12-11): slice S6 built, the web side of actions

Built from the design above; awaiting the owner's review of the change. Web only: no change to `apps/api`, `contracts`, `catalog`, `renderer` or `agent`, and no export added. Code: `apps/web/src/features/workspace` (`use-workspace-commands.ts`, `command-outcome.ts`, `action-queries.ts`, `components/actions-panel.tsx`); tests: `actions-panel.test.tsx` and the existing workspace tests. The shell and `shared/ui` are in the [ADR 0009 status note](0009-frontend-stack.md#status-note-2026-12-11-slice-s6-the-shell-and-sharedui).

### Built

- **Dispatch.** An `action` route sends `POST /sessions/:id/actions` with the strict `ActionRequest`: `surfaceId`, `surfaceRev`, `elementId` and the offer's `args` are read from the stored surface on screen, never from the event payload. An `agent` route sends the renderer's `Interaction` to `POST /sessions/:id/interactions`. A `data` route stays local.
- **Idempotency key.** `crypto.randomUUID()` per click. While the server has not answered (a network failure, a `5xx`, a `429` or an unreadable body), the request is kept and the same key is sent again, by "Retry the request" or by clicking the same card. After any answer the key is dropped. An agent event retried the same way keeps its `clientEventId`.
- **No false success.** Only a record `executed` is shown as done. `failed` says nothing changed; `202` says waiting for approval or in progress; `403 action_denied` names the denial reason in words; `403 forbidden`, `404`, `400` and `401` each have their own sentence. After every answer the surface renderer is mounted again, so a card shows only what the server says, and focus moves to the answer, a `status` region in the actions panel.
- **Blocked offers.** An offer the server denied, refused (`404`, `400`, `403`) or reports taken, closed, rejected or expired is not sent again for that surface revision, and its `ApprovalCard` gets no effect summary, so it cannot be approved. `describeAction` returns the summary only for an offer of the current revision that `GET /sessions/:id/actions` lists with `blocked: null`.
- **Actions panel.** It lists the session's offers and records from `GET /sessions/:id/actions`: server-written summary, status, requester, denial reason, the requester's rejection reason and the approval state. Nothing on the agent's surface feeds it. It refreshes on `action.result` and `approval.updated` from the stream and polls every 5 seconds only while a record is `executing` or `pending_approval`. When a record's status changes, the snapshot is read again.

### Judgment calls

- **A `409` is explained from a fresh read,** not from the error message: a different `surfaceRev` means the card changed; `blocked: case_closed` the closed case; `already_requested` an offer already taken; anything else a refused repeat. For an interaction, the fresh snapshot tells a changed view from an active run; the rest is "nothing is pending, or the case is closed".
- **The denial reason** of a `403 action_denied` is read from the envelope message (`The action was denied: <reason>`) and accepted only if it is a `DenialReason`; otherwise the notice gives no reason. The panel shows the reason from the typed record.
- **Freshness.** The workspace polls the actions read every 5 seconds while something is pending or executing, and reads the snapshot when a status changes, rather than reading the snapshot itself every 5 seconds.
- **Rejected offers.** The server allows an identical request again after `rejected`, `expired`, `denied` or `failed` (_Requests_ above). The web refuses it for the same surface revision after `rejected`, `expired` and `denied`; a new revision is offered again. `failed` stays sendable, as the S3 amendment keeps the card.

### Known limits

- **The requester's reject still answers `400`.** The `ApprovalCard` sends `{ actionId }` without the reason the interactions route requires. The reason field is a renderer change, which slice S6 was not allowed to make; it waits for the owner.
- **The draft editor's send button stays enabled** after its offer is blocked: the renderer decides that button. The web refuses the click and says why; only the `ApprovalCard` can be disabled from the host, through `describeAction`.
- The renderer's card texts ("Approval sent", "Sent for approval", "Your answers were sent to the agent") still appear between the click and the answer; the remount replaces them with the server's answer.

## Amendment (2026-12-12): slice S7 built, agent proposals, the requester reject and journeys 1, 3 and 4

Built from the S7 task; awaiting the owner's review. No change to `apps/api`, `contracts` or the CI workflow, and no export added. The agent side is in the [ADR 0010 amendment](0010-agent-integration.md#amendment-2026-12-12-the-agent-proposes-actions-and-forms-phase-6-slice-s7), the Gate A result in the [ADR 0008 status note](0008-generative-ui-runtime.md#status-note-2026-12-12-gate-a-review-in-slice-s7-behaviour-and-text-only).

### Built

- **Requester reject with a reason (web).** The card's reject event and a "Reject this request" button on each `pending_approval` record of the actions panel open a dialog (`components/reject-dialog.tsx`, Radix). The reason is required, trimmed and at most 500 characters, as the contract says; a blank reason sends nothing. Escape or Cancel sends nothing and says so. The request is `{ actionId, reason }` through the interactions route. Answers: `200` "Rejected. Nothing ran, and the agent was told your reason."; `409` with an active run "Not saved: the agent is still working…"; `403` only the requester may reject; `404` and other `409`s as in S6. Focus goes to the answer, or back to the panel button after a cancel. This resolves the S6 limit "the requester's reject still answers `400`".
- **Draft editor.** It shows the server-written summary and keeps Send disabled for a blocked offer (ADR 0008 status note). This resolves the S6 limit on its send button.
- **Journeys 1, 3 and 4** (`tests/e2e/src/journeys.spec.ts`, Playwright project `journeys`): against the built API with the fake runner, signing in through the sign-in form. Journey 1 (tier 1, late delivery): the run's phases and tools, the timeline, a refund within the limit approved, a draft edited, revised by the agent and sent. Journey 3 (tier 2, account access): an escalation approved and a reply sent that holds no security detail. Journey 4 (manager, missing facts): a form answered, the same surface re-planned, an internal note sent. Each checks the screen and the action records from `GET /sessions/:id/actions` (status, arguments, summary, requester, `executedAt`).
- **Reset between journeys.** The harness has a `reset` control that stops the API, resets the database with `apps/api/src/scripts/db-reset.ts` (no shell) and starts it again. Before any reset it refuses a host that is not this machine (`127.0.0.1`, `localhost`, `[::1]`) or a database name that does not end in `_e2e`, for both URLs Playwright describes; the refusal is a `403` and nothing is truncated.

### Judgment calls

- The panel shows the reject button on every `pending_approval` record; the server refuses anyone but the requester with `403`.
- Journey 4 proposes an internal note after the form, so the journey ends with a recorded action.
- The journeys are not keyboard-only; keyboard use of the dialog is covered by component tests, and keyboard-only approval is journey 2 (S8).

### Known limits

- **No audit-row assertion in the journeys.** There is no audit read before S9, and reading the database from `tests/e2e` would need an `apps/api` script, a new dependency or a boundary exception. The journeys check the action records through the API instead. Options: a test-only audit script run by the harness with the same target check, `pg` in `tests/e2e`, or S9's audit read.
- **The escalation summary hides the reason.** The server writes "Escalate this case", so the approver does not see the reason in the server's words. Proposal: include the reason in the registry summary (an `apps/api` change).
- A `409` on a reject that is not an active run says that nothing is pending or the case is closed, without telling which.

## Amendment (2026-12-14): slice S8 built, the approvals screen and journey 2

Built from the S8 task; awaiting the owner's review. No production code changed outside `apps/web`, no export of `contracts`, `catalog` or `renderer` was added, and the CI workflow is unchanged. Code: `apps/web/src/features/approvals`; tests: `approval-queue.test.tsx`, `journeys.spec.ts`, `harness.spec.ts`.

### Built

- **Screen.** `/approvals`, linked for `tier2` and `manager` only. Opened by another role, it shows that approvals are not available for that role, from the server's `403`. Each row holds what the server stored: case, order, action, amount and currency, requester, requested time, expiry and the server-written summary. A row past its expiry at the last read, or already decided, has no controls, and a request without a summary can't be approved.
- **Polling (D-18).** The queue is read every 10 seconds while the page is visible and after every decision. Polling stops after a `401` or `403`. One page of 100, the oldest first, is listed, and the screen says when there are more.
- **Deciding.** Approving takes one confirmation that repeats the amount, currency and order; rejecting takes a reason of 1 to 500 characters. The approval id sent is that of the row shown. Every control is disabled until the answer and the fresh queue are there.
- **Outcomes.** Only a record `executed` is shown as approved and run. `202` is in progress; `failed` and `denied` say that nothing was done; `403` names self-approval, the approver's limit or the role; `404` says the request is gone. A `409` is explained from a fresh read of the session's actions and the case: decided (by whom), expired, or closed. Without an answer the screen says that the decision may have arrived.
- **Focus.** It goes to the answer after a decision, back to the button after a dismissal, and to the heading when the row is gone.
- **Journey 2,** as two tests: a tier 1 refund above the limit, approved by tier 2 with the keyboard only and run once; and the same request refused to its requester, then rejected by a manager with a reason, with nothing run. Both check the screen, the action record and the approval row.

### Fixes to S7

- **Requester reject.** The request or offer the person chose is compared with what the card offers now, when the dialog opens from the panel and again on confirm. If they differ, nothing is sent, the dialog closes, the view is read again and the notice says that the card changed.
- **Expiry tests.** The test of the unscoped sweep plants its approvals a century overdue, so the sweep's batch of 100 takes them first, whatever earlier runs left. The sweep is unchanged.
- **End-to-end reset.** The refusal now has tests: another database name, one of two names wrong, a name that only contains the suffix, another host, and no target. The condition is unchanged.

### Judgment calls

- The dialog, the notice, the action and denial wording and the parsing of a denial reason moved from the workspace feature to `shared`, as their second consumer arrived.
- The confirmation puts focus on Cancel, so a held Enter key can't approve.
- The optional reason of an approval is not offered.
- The approver's own request keeps its controls; the server refuses the decision and the screen says why.

### Known limits

- **The journey's self-approval check is a role refusal.** The requester is tier 1, so the `403` comes from the role. No fixture order exceeds the tier 2 limit, so no approver can have a pending request of their own there. The `self_approval` refusal is covered by `approvals.int.test.ts` and the component tests.
- **A request whose card was re-planned** can't be rejected by its requester, because the reject is bound to the card's current offer. An approver can still reject it, or it expires.
- **No audit-row assertion in the journeys** before S9, as in S7.
- **The reset checks the target Playwright describes,** not the URLs in the harness's own environment. The Playwright configuration derives both from the same values; a harness started by hand with a false description is not caught.

## Amendment (2026-12-15): slice S9 built, the log, audit and replay screens and journey 5

Built from the S9 task; awaiting the owner's review. `contracts` gains the six names approved for this slice ([ADR 0008 status note](0008-generative-ui-runtime.md#status-note-2026-12-15-contracts-exports-added-in-slice-s9)); `catalog`, `renderer`, `agent` and the CI workflow are unchanged. Code: `apps/api/src/features/audit` (`reader.ts`, `details.ts`, `routes.ts`), `features/events` (`readLog`), migration `0007_great_titania`, `apps/web/src/features/audit`. Tests: `audit-read.int.test.ts`, `details.test.ts`, `e2e-reset.int.test.ts`, the response-shape and migration suites, the component tests of the web feature, and `journeys.spec.ts`.

### Read side

- **`GET /api/v1/sessions/:id/log`.** Pages of the session's events by `seq`, each with its time: what the stream sends, without a run or an open connection. A stored row that is no longer a valid event is left out, so its number is missing.
- **`GET /api/v1/sessions/:id/audit`.** The audit entries of one case, newest first.
- **`GET /api/v1/audit`.** The organization's entries, newest first, filtered by type, actor, session and time (`from` inclusive, `to` exclusive).
- **Details by allowlist.** Each audit type lists the detail keys a reader may see, with their shapes; a type or value that is not listed shows nothing. Left out are the model name, token counts, step counts, and the ids the model chose.

### Reader rules as built

These are the rules under _Readers_ above, enforced by the server:

| Read               | `tier1`                          | `tier2`, `manager` | `admin`              |
| ------------------ | -------------------------------- | ------------------ | -------------------- |
| Log, audit of case | Assigned cases; another is `404` | Every case         | `403`                |
| Organization audit | `403`                            | `manager` only     | `200`, metadata only |

- **Metadata only.** An admin gets the same rows with empty `details`. The subject id of a refused offer, which the model chose, is replaced by `withheld`.
- **Cursors.** An audit cursor names its organization. One from another organization answers `400`, and the query filters by the caller's organization whatever the cursor holds. The log takes a sequence number, which counts inside one session.

### Indexes and access paths

Migration `0007` adds one index, `audit_log_organization_session_created_idx (organization_id, session_id, created_at)`. Measured with `EXPLAIN (ANALYZE, BUFFERS)` on 50,265 audit rows, 20,247 of them in the organization read:

| Query                                  | Access path                                                                        |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| One case, first and later pages        | The new index: 9 buffers, against 31 with the older index and a filter             |
| Organization, first and later pages    | `audit_log_organization_created_idx`, which existed                                |
| Organization, `from` and `to`          | The same index                                                                     |
| Organization by type                   | The same index, with the type as a filter (741 rows read and dropped for one page) |
| Organization by an actor with few rows | No index serves it: a sequential scan                                              |
| Session log                            | `events_pk`                                                                        |

No query of this slice reads `runs`, so the `runs` index for usage is left to S10a.

### Screens

- **Log and replay,** `/cases/[caseId]/log`, linked from the workspace of an open or closed case. It merges the log with the audit entries the log does not carry (requests, denials, refusals) into ordered steps; each says who acted (a person, the agent or the system), when, and what was done, in the server's words. Choosing a step shows the case view as it stood then, with its controls disabled, and the decisions made so far. The agent's own text appears only as a quotation marked "Written by the agent, not checked by the server".
- **Audit log,** `/audit`, linked for `manager` and `admin`. Opened by another role, it says that the page is not available for that role, from the server's `403`.

### Journeys

- **Journey 5,** as three tests: a manager replays a closed case step by step with the keyboard and compares it with the records, the log and the audit entries; an admin is refused the replay and reads metadata only; a tier 1 agent gets `404` for a case that is not theirs.
- **Its history** is written in the end-to-end database only, by the real services with the fake runner, while the case is open and assigned to the requester; the case is then closed and given back (`apps/api/src/scripts/e2e-history.ts`). Ids and keys are generated at run time, and no fixture changed. Only journey 5 asks for it.
- **Audit assertions in journeys 1 to 4.** Each reads the case's entries through the API with the signed-in person's cookie and expects exactly the action and approval rows of that journey, with actor, subject and case. This closes the S7 and S8 limits on audit rows.

### Reset hardening

This closes the last S8 limit. The harness now runs `apps/api/src/scripts/e2e-reset.ts` instead of `db-reset.ts`. It asks `current_database()` on the connection that would drop the tables, and refuses any name that does not match `^[a-z0-9_]+_e2e$`. The harness's own check of host and name stays in front of it. `db:reset` is unchanged.

### Judgment calls

- **The audit of one case has no shape of its own.** The Gate A list names none, so it takes `PageQuery` and answers `ListAuditResponse`.
- **`LogQuery.limit` defaults to 100,** which the Gate A list did not set.
- **The log is read by the `events` feature and the audit by `audit`,** each behind the visibility check of `sessions`.
- **Opening the log of a case nobody has worked on** creates its empty session, as opening the workspace does.

### Known limits

- **Cancelling a running run** writes `run.ended` with the person who started the run, not the one who cancelled it. The executor did this before S9. The screen therefore says "A person" cancelled it.
- **The case's audit** is read up to 2,000 entries; past that the screen says it is not complete.
- **A log page** holds up to 200 events with whole surfaces. Its size on a long session was not measured.

## Status note (2026-12-17): slice S10a, the actor of a cancel and of the stale-run sweep

Built from the S10a task; awaiting the owner's review. This resolves the first known limit of the S9 amendment. Code: `apps/api/src/features/runs` (`executor.ts`, `service.ts`) and `apps/web/src/features/audit/case-timeline.ts`; tests: `runs.int.test.ts` and `case-timeline.test.ts`. No export of `contracts`, `catalog` or `renderer` changed.

- **A cancel** writes `run.ended` with the person who cancelled and the cancel request's id in both branches of `cancelRun`. For a run working on this API process, the stop reason `cancelled` now carries them to the executor, which writes the row. The branch without a local executor already did so.
- **The stale-run sweep** writes `run.ended` with a null actor, the system, as the S4 amendment decided for an expiry. It wrote the person who started the run.
- **The timeline** of the log names the person the cancel's row records, or the system for a row without an actor.
- **Rows written before this note stay as they are,** because `audit_log` is append-only. A cancel of a working run written before then names the person who started the run, with the request id of the start or retry; the timeline recognises that request id and says "A person" for those rows, as it did before. It also says "A person" when no row of the cancel was read, past the 2,000 entries of the case's audit for example. A sweep row written before then names the person who started the run, with request id `reaper`; the timeline shows a swept run as ended by the system from its log event, and the audit list still shows that person.

## Status note (2026-12-17): slice S10a, usage read side

Built from the S10a task; awaiting the owner's review. Code: `packages/contracts/src/usage.ts`, migration `0008_bouncy_tomas`, `apps/api/src/features/usage`, `apps/web/src/features/usage` and the route `/usage`. Tests: `usage.test.ts` in `contracts`, `usage.int.test.ts`, the response-shape and migration suites, the colocated route and service tests, the web feature's tests, and two usage tests in `journeys.spec.ts`. The [ADR 0008 status note](0008-generative-ui-runtime.md#status-note-2026-12-17-contracts-exports-added-in-slice-s10a) lists the exports.

### Owner decisions (2026-12-17)

The Gate A list named `UsageResponse` but not its fields, and neither it nor the Phase 6 Step 1 report said how the range ends, whether there is paging, or what a partial cost is. The owner decided:

- **`UsageQuery`:** strict `{from, to}`, both required `YYYY-MM-DD` UTC days, `from` included and `to` excluded, at most 92 days apart. The screen shows the last day as included and converts it.
- **`UsageResponse`:** strict `{rows, totals}`, no paging. A result above the row cap answers `400` asking for a narrower range, never a cut list. The server sums the totals over every row of the range, in integers.
- **`costMicros`** is `null` in a row or in the totals when any run it covers has no cost. The screen says "Cost not available for some runs".
- **No filter by person.** `tier1` and `tier2` are held to their own runs; an `admin` gets the same rows as a `manager`, which hold no case content.

### Built

- **Shapes.** A `UsageRow` is `{userId, name ≤ 200, day, runs ≥ 1, inputTokens, outputTokens, costMicros}`, each count a safe non-negative integer. The cap is 5,000 rows, in `contracts` and in the service, each pinned by a test.
- **`GET /api/v1/usage`.** One grouped query per request over `runs`, by organization, by `started_at` in the range and, for `tier1` and `tier2`, by `started_by`. A run counts on the UTC day it started, for the person who started it, whatever its status; a retried run is one run. The route parses the query and the answer.
- **Exact sums.** Postgres sums are read as text and added as `bigint`. Column types bound no sum (`runs` has `int4` tokens and a `bigint` cost, and no daily run cap exists), so a sum past `Number.MAX_SAFE_INTEGER` answers `400 validation_failed` asking for fewer days rather than a rounded number. This guard is a judgment of the build: the owner asked to stop if a sum could pass that bound, and in practice it takes millions of runs a day or a cost of about 9 billion price units.
- **Screen.** `/usage`, linked for every role, says whose runs it shows, that days are UTC and the last day is included, and shows the server's rows and totals in a table. Costs are the server's micro-units placed as decimals, in "price units", because no currency is recorded.

### Index and access path

Migration `0008` adds only `runs_organization_started_idx (organization_id, started_at)`, the index deferred from S9. It serves the usage query: organization equality and a `started_at` range. Measured with `EXPLAIN (ANALYZE, BUFFERS)` on the SQL the API sends, on a copy of the development database holding 12,004 runs, 6,004 of them in the organization read:

| Query                              | Without the index                                        | With it                                                                       |
| ---------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Organization, 92 days (1,567 runs) | `runs_organization_session_idx`, 6,004 rows, 408 buffers | `runs_organization_started_idx`, 1,567 rows, 135 buffers                      |
| Organization, 7 days (118 runs)    | the same, 408 buffers                                    | the new index, 118 rows, 27 buffers                                           |
| Own runs, 92 days (390 runs)       | the same, 5,614 rows removed by the filter, 408 buffers  | the new index, then a filter on `started_by` removing 1,177 rows, 135 buffers |

The own-usage query is served by the organization and time only; no index includes `started_by`.

### Known limits

- A member whose name is longer than 200 characters makes the answer fail its own parse (`500`). Names come from the seeded accounts; nothing limits their length.
- The screen computes its first range from the browser's clock at first render; across UTC midnight the server render and the browser can disagree on today.
- Usage reads are not audited and have no rate limit (Phase 7).
- In the end-to-end data every run has a `null` cost, because the end-to-end API sets no prices, so a recorded cost is shown only by component and integration tests.

## Status note (2026-12-17): slice S10b part one, names, the hook test and the usage range

Built from the S10b task; awaiting the owner's review. This resolves the first two known limits of the S10a usage note. No export of `contracts`, `catalog` or `renderer` changed. The members part of S10b is not built: the record does not decide the shapes of `ListMembersResponse` and `MemberResponse` or the bounds of `Member`'s strings, and the task stopped there for the owner.

- **Member names.** Only `UsageRow.name` is bounded in `contracts` (200); `PersonRef.name` has no bound, and tightening it would change an approved export. One rule in `platform/auth` (`member-name.ts`) now holds the bound: `ensureUser`, which the seed uses, refuses a longer name, and every response that names a member (usage rows, the requester and decider of an action or approval, the actor of an audit entry) cuts a longer stored name to 200 characters ending with `…` before its `parse`. The session log carries no names. Tests: `member-name.test.ts` and `member-names.int.test.ts`, which stores long names directly and reads them back through usage, both audit lists, the session's actions and the approvals list, each `200`.
- **Usage starting range.** The screen reads today's UTC day from the browser only after hydration, so the server's HTML is the same on either side of UTC midnight and holds no day. Tested with a fixed clock at `23:59:59.999Z` and `00:00:00.000Z` on each side.
- **A repository test that depended on load.** The file guard's `git ls-files` call has a 5-second limit and blocks when it is exceeded. Three of its tests failed that way under a full parallel test run. The guard now takes an optional `--git-timeout-ms=` argument, which Claude Code does not pass, and the tests pass 60 seconds. A value that is not a positive whole number blocks, as before any timeout.

## Status note (2026-12-18): slice S10b, members and roles

Built from the S10b task; awaiting the owner's review. Code: `packages/contracts/src/members.ts`, three new `AuthPort` methods in `platform/auth/better-auth.ts`, `apps/api/src/features/organizations` (`members.ts`, `routes.ts`), `apps/web/src/features/settings` and the route `/settings`. Tests: `members.test.ts` in `contracts`, `members.int.test.ts`, the response-shape suite, `organizations/routes.test.ts`, the settings feature's tests and the `members:` journey in `journeys.spec.ts`. The [ADR 0008 status note](0008-generative-ui-runtime.md#status-note-2026-12-18-contracts-exports-added-in-slice-s10b) lists the exports and the [ADR 0005 status note](0005-auth-integration.md#status-note-2026-12-18-authport-writes-the-member-row) the port's writes.

### Owner decisions (2026-12-18)

The Gate A list named the member exports and their fields but not the shape of the answers, the bounds of the strings or how the last-admin guard holds under concurrency. The owner decided:

1. **`ListMembersResponse`:** strict `{members: Member[]}`, no paging, at most 500 rows. Above that the answer is `400` with the existing error convention, never a cut list. Paging is deferred to Phase 7.
2. **`MemberResponse`:** strict `{member}`. **`MemberParams`:** `{id}`, matching `/members/:id`.
3. **`Member` strings:** `id` 1 to 128 characters like `UserId`, `name` at most 200 (the rule of S10b part one, cut at read time), `email` at most 320.
4. **Readers:** only `admin` reads and changes members; any other role gets `403`. The settings screen holds only members.
5. **Writes:** a role change goes through `AuthPort`, which writes the `member` row. No Better Auth organization endpoint is opened; the auth mount still refuses all 51 path and method pairs of its inventory.
6. **Last-admin guard:** in one transaction, lock the organization's admin member rows in id order, check, write the role and write the audit row. A concurrent test demotes the last two admins at once and expects exactly one success and no deadlock.
7. **Next request:** a test proves that a changed role applies on the member's next request.

### Rules as built

- **Routes.** `GET /api/v1/members` lists the caller's organization, ordered by name then id. `PATCH /api/v1/members/:id` takes a strict `{role}` of the four product roles and answers `{member}`. Both parse their input and their answer. A member row without a product role is neither listed nor changeable (`404`).
- **Order of the checks**, inside the transaction after the lock: an unknown or foreign member is `404`; demoting the organization's only admin is `409` "The organization must keep at least one admin"; one's own row is `409` "You cannot change your own role"; the same role answers `200` and writes nothing; otherwise the role and the audit row are written. A sole admin demoting themselves therefore gets the last-admin answer.
- **The lock.** `lockMembersForRoleChange` takes `SELECT … FOR UPDATE OF member` on the organization's admin rows and the target row, ordered by `member.id`. Two demotions of the last two admins lock the same rows in the same order: the second waits, then reads the committed demotion and counts one admin, so it answers `409`. The transaction locks no session row and calls no session writer; `lock.test.ts` now lists `organizations/members.ts` among the files that may open a transaction.
- **Audit.** A change writes `member.role_changed`, subject `member` and the member id, the actor, the request id and details `{from, to}`, which the details allowlist in `audit/details.ts` admits. A `manager` reading the audit list sees the details; an `admin` sees `{}`, as for every entry. Refusals (`403`, `404`, `409`, `400`) are logged only: the refusal list of the 2026-12-10 amendment names no member refusal, so this follows its "logged only" side. This is a judgment.
- **When a change applies.** `resolvePrincipal` reads `member.role` on every request; there is no cookie cache of the role. The member's next request runs with the new role, and a request already authenticated finishes with the old one. Pending approvals the member requested are checked again at execution, as built in S4.
- **Email.** `ensureUser`, which the seed uses, refuses an email longer than 320 characters, so a stored email always fits `Member`.

### Tests and enforcement

- `members.int.test.ts` (30 tests): the exact fields; `403` for `tier1`, `tier2` and `manager` and `401` without a session; organization isolation, the foreign `404` included; a long name cut; the cap answering `400` with an injected smaller cap; the role applying on the next request with the same cookie (`/approvals` `403`, then `200`, then `403` again); the audit row and its reading by `manager` and `admin`; same role, own role, sole admin, one admin demoting another; bad bodies; a missing origin; and two races, each over five rounds. The HTTP race checks that exactly one request succeeds and one admin remains. The service race holds both callers at the lock until both have arrived, then expects exactly one success, one `409` with the last-admin message and one audit row per round.
- The `members:` journey changes a `tier1` agent to `tier2` on the screen and finds the approvals queue open to them on their next request. It checks that the admin's own row offers no change, both `409` answers and the audit list read with the admin's session.
- Each guard was removed in turn (own-role check, last-admin check, `FOR UPDATE`, the organization filter, the audit row, the answer's `parse`) and the suite went red, then the file was restored.

### Known limits

- At most 500 members are listed; a larger organization gets `400` until paging (Phase 7).
- Fastify's default `maxParamLength` of 100 answers `414` to a longer id before the route parses it, so the `MemberParams` bound of 128 is reached only by direct parsing.
- In the HTTP race the losing request can authenticate after the winner commits; it then holds the new role and gets `403` instead of `409`. The service race proves the `409` path.
- Refusals write no audit row, and role changes have no rate limit (Phase 7).

## Status note (2026-12-18): slice S10c, policies screen and the "assigned to me" filter

Built from the S10c task; awaiting the owner's review. Web, tests and documents only: no change to `apps/api` production code, `contracts`, `catalog`, `renderer`, `agent`, the database or the CI workflow, and no export added. Code: `apps/web/src/features/policies`, the route `/policies`, `apps/web/src/features/cases` and the navigation link. Tests: `policy-list.test.tsx`, `case-list.test.tsx`, `case-list-filter.int.test.ts` and the `filters and policies:` journey in `journeys.spec.ts`.

### Two S10b points checked

- **Unit count.** The S10b report listed 37 new unit tests, the total rose by 33. The report's "contracts 11" was a miscount: `packages/contracts/src/members.test.ts` has had 7 tests since `f0c4306`, which added it. The others match (routes 5, settings 20, API client 1), and no test line was removed between `b855efa` and `4eecb48`; the one changed line adds `Settings` to the admin's expected navigation.
- **Gitleaks files.** The S10b scan read the 43 changed files plus the task's progress note under `_tasks/`, which `.git/info/exclude` ignores and which is never committed. Nothing was left over.

### What the record decides, as built

- **Policies screen.** ADR 0007 opens `GET /policies` and `GET /policies/:versionId` to every authenticated role, and PRD 3.4 makes `/policies` a "read-only list with versions in the MVP". So the screen is linked for all four roles, has no control that changes a policy, and reads only those two routes, which already had their role, isolation and response-shape tests. No route or contract was added. A `403`, which no role gets today, says that policies are not available for the role.
- **What it shows.** Every version with its status, creation time and the refund approval limit of each role, as the server answers, and each version's clauses on demand. Limits are minor units without a currency: ADR 0007 says a policy stores none, and the S3 amendment checks a refund against the order's currency. The approval lifetime is not shown, because the 2026-12-10 amendment gives it "no export and no screen".
- **One source.** The screen holds no copy of a limit. A component test changes the server's answer and sees the new limit; the journey compares every cell with `GET /policies` read with the signed-in session.
- **M-6.** `features/policies` now holds the policy queries and `findPolicyClause`; the workspace's renderer host and the replay import them from there. The key values are unchanged (`['workspace', 'policies']` and `['workspace', 'policies', versionId]`), and a test pins them.
- **"Assigned to me" (decision 21).** `ListCasesQuery.assignee` already existed, so no contract changed: the toggle sends the signed-in person's own id from `/me`, and the server narrows the list within the visibility of ADR 0007. The filter lives in the URL as `?assigned=me`. `tier2` and `manager` get the toggle; `tier1`, whom the server already holds to their assigned cases, gets a sentence instead; `admin` keeps the `403`.

### Judgment calls

- The record does not say whether a `tier1` agent sees the toggle hidden or shown as on. It is hidden and replaced by a sentence, because a control that cannot change anything would be misleading.
- The filter value is `assigned=me`, not an id, so a shared link means "the person who opens it".
- The toggle replaces the URL rather than pushing a history entry.

### Known limits

- The status and type filters the API takes still have no control, and only the first page of 100 cases is listed.
- The filter journey only reads, so skipping the reset does not make it fail on its own; the other journeys do.
- Clause text is shown as the server stores it, as text.

## Status note (2026-12-18): Phase 6 closing, slice S11

Awaiting the owner's review. Tests and documents only: no production code, contract, catalog, renderer, agent, database or CI change, and no export or snapshot changed.

### What Phase 6 built

Slices S1 to S10c, each recorded above: the auth mount allowlist; export snapshots; actions with the registry, `decideAction`, the two-transaction mock executor and its fence; approvals with self-approval refused, the approver's limit, the requester re-authorized and the cross-organization expiry sweep; agent interactions and both reject paths; the web actions panel and shell; agent proposals; the approvals, log and replay, audit, usage, members, policies screens and the "assigned to me" filter; journeys 1 to 5 and the usage, members and filter journeys.

### Verification

- The [verification matrix](../architecture/phase6-verification.md) checks every journey, every decision of this record, every Phase 6 route, the boundaries and Gate A against named tests. No security or tenant-isolation defect was found.
- Closed by tests in S11: `GET /sessions/:id/actions` now has its hidden-case `404` and `admin` `403` tests, and the missing-`Origin` refusal is tested on the action, decision and interaction routes (`actions.int.test.ts`). The Gate A export tests of `contracts` and `renderer` get a 60-second timeout: each builds a whole TypeScript program, which took up to 20 s under heavy load against Vitest's default of 5 s. No assertion or snapshot changed.
- Not built: a journey in which a `tier2` requester is refused their own approval. The refund check reads orders from the in-memory fixtures (`BUSINESS_DATA`, through `cases/case-data.ts`), the largest Harbor order is 134.00 and the `tier2` limit is 500.00, so no seed can create such a request without a shared fixture change, a production change or a lower limit. It waits for the owner. The S8 known limit "the journey's self-approval check is a role refusal" therefore still holds; the rule itself is covered by `approvals.int.test.ts` and the approvals screen's component tests.

### Deferred

Everything deferred by this record and its notes, the threat model, the roadmap and CI is listed with its source, risk and target phase in the [Phase 7 and 8 backlog](../architecture/phase7-8-backlog.md). The owner's manual checks, the live agent smoke test included, are in [Phase 6 owner checks](../architecture/phase6-owner-checks.md).

### Self-approval journey (2026-12-18), Phase 6 done

The owner chose to promote the requester rather than change a seed, a fixture or a limit. Journey `journey 2: a requester promoted to tier 2 cannot approve their own refund, a manager approves it and it runs once`: a `tier1` agent asks for a 57.00 refund on HG-1002, which waits for approval; an admin makes them `tier2` on the members screen; their own approval answers `403` `action_denied` with `self_approval`, the screen says so, the request stays pending and one `approval.refused` audit row names the reason; a manager approves and the action runs once, checked through the API with each person's session. Removing the self-approval check in `features/actions/approvals.ts` turned the journey red. The "Not built" point above is closed, and so is the S8 known limit that the journey's self-approval check was a role refusal. No production, contract, catalog, renderer, agent, database or CI change. With this, Phase 6 is done; the [backlog](../architecture/phase7-8-backlog.md) holds what is deferred.

## Amendment (2026-12-22): Phase 7 decisions on refusals, denials and stuck actions

Decided by the owner with [ADR 0014](0014-phase-7-security-observability.md) (D3, D5, D11). Nothing here is built yet; each point names its slice.

### Audit of refusals (P7-S5)

This extends _Audit of refusals_ of the 2026-12-10 amendment.

- **Role changes.** The `409` refusals (the last admin, one's own role) and the `403` of a non-admin who tries to change a role write an audit row. `400` and `404` stay logged only. This replaces the judgment under _Rules as built_ of the S10b status note that every member refusal is logged only.
- **Closed case.** A refusal on a closed case is logged only. This settles the second point under _Not decided_ of the 2026-12-10 amendment.
- **Sign-in.** A success writes an audit row; a failure is a log line without the email plus a counter. This replaces "so does the sign-in audit of PRD 9.4" as a plan.
- **Reads** of the audit log and usage are logged, not audited.
- **Escalation.** The server-written summary of `escalateCase` includes the reason, closing the S7 known limit "The escalation summary hides the reason".

### Repeated denials and `appendOnce` (P7-S5)

- A denied action asked again runs the rules first. Only when the fresh result has the same reason as an identical denial already stored in the session (same actor, action, arguments and reason) is the stored denial returned, with no new action row and no new audit row. A changed role, limit or order is never answered with an old denial.
- `appendOnce` takes an advisory lock on its dedupe key in the same transaction, which closes the S3 known limit that two identical refusals at once can write two rows.

### Stuck `executing` actions (P7-S10)

_Sweeps (D-15)_ stands: the recovery sweep stays deferred until an executor other than the mock exists. Phase 7 adds detection: a log line and a counter for an action `executing` longer than a threshold, and a read-only query that lists them for an operator. The future sweep follows these rules:

- It claims a row with `attempt + 1` under the session lock.
- It calls again only an executor that declares itself idempotent by key (`actions.id`).
- It never marks an unknown outcome `failed` on its own.
- After a set number of attempts it hands the action to a person.

### Approvals screen (P7-S13)

- **One's own request.** The screen hides Approve, with a sentence, when the viewer is the requester. This replaces the S8 judgment call "The approver's own request keeps its controls". The server rule stays the authority: the self-approval journey asserts that the control is absent and sends the decision through the API with the same signed-in session, which still answers `403` `self_approval`.
- **A re-planned card** still can't be rejected by its requester (S8 known limit); an approver can reject it, or it expires.

## Status note (2026-12-23): P7-S5, repeated denials, appendOnce and refusals

Built as the amendment of 2026-12-22 decided; the sign-in row, the read lines and the stream cap are in the [ADR 0014 status note](0014-phase-7-security-observability.md#status-note-2026-12-23-p7-s5-built).

### Repeated denials

- **Rules first.** A request runs every rule as before. Only when the outcome is a denial does the service look, in the same transaction under the session lock, for a stored denial of the session with the same requester, action, arguments hash and reason. When it finds one it answers that denial's `403` `action_denied` with its reason and writes no action row and no audit row; a line `repeated denial answered with the stored one` names the stored row's id. Otherwise the denial is stored and audited as before.
- **Scope.** The window is the session, as decided. The lookup filters by the caller's organization and the session.
- **Concurrency.** Five identical requests at once store one denial and one `action.denied` row, because the session lock serializes them.
- **Idempotency check.** The `idempotencyKey` of a repeated denial is not stored: the answer is the stored row's, and nothing is written under the new key. So a key answered with a stored denial is still free. Tested: after the rules change, the same request under that key executes once (`200`); the same key again answers the same action id; the same request under a fresh key is `409`, an identical action already executed; the first key still answers its stored denial; the executor is called once. Nothing executes twice, and no key answers a request it did not store.
- **Web.** A repeated denial gets the same `403` body as the first one, so the panel shows the same reason notice, and the session's actions list holds the one stored denial.
- **Existing test changed.** "denies with 403 action_denied, records the reason and audits every denial" expected two denied rows and two `action.denied` rows for two identical requests; it now expects one of each and two identical `403` answers. The amendment decided this.

### `appendOnce`

`appendOnce` takes `pg_advisory_xact_lock` on its dedupe key (organization, actor, type, subject and reason), then checks and writes in one transaction, or in a savepoint of the caller's transaction, so the lock lasts until the caller commits. Twenty identical calls at once write one row; while one transaction holds a key, a call with the same key waits and a call with another key does not. This closes the S3 known limit. Lock order: [ADR 0011 status note](0011-sse-gateway.md#status-note-2026-12-23-the-audit-dedupe-lock-p7-s5).

### Refusals

- **Role changes.** As decided; the rows are described in the ADR 0014 status note. The judgment under _Rules as built_ of the S10b status note is replaced for `403` and `409`.
- **Closed case.** An action request on a closed case now writes the line `action request refused: the case is closed` with the request id, organization and session, and stays `409` with no row, like the approval decision on a closed case.
- **Escalation.** The summary quotes the reason as the agent's proposal, on one line and at most 300 UTF-16 units, the measure of the contract's bound, without splitting a character: `Escalate this case. Reason proposed by the agent, not checked by the server: “…”`. It is plain text, and the web shows it as text. This closes the S7 known limit "The escalation summary hides the reason". No audit row or replay step gains case text: audit rows hold no summary, and the replay reads the session log, which case readers already get.

## Amendment (2026-12-27): a person can reject a proposal that nobody requested (B113)

Decided by the owner on 2026-12-27. It replaces "A reject with nothing pending answers `409`" and "A rejection is a decision on a request" of the 2026-12-10 amendment for slice S5, for a proposal on an `ApprovalCard` that is still available. Everything else about the requester's reject and the approver's stands. The reason: Reject on such a card could never be stored, so the typed reason reached nobody.

### Built

- **Route.** `POST /sessions/:id/actions/decline` takes the renderer's `Interaction` and answers `ActionResponse` with `200`. Both schemas existed; no export of `contracts`, `catalog` or `renderer`, no snapshot and no migration changed. It counts against the `actionRequests` limit.
- **What is stored.** An `actions` row with status `rejected`, the reason in `decision_reason` and no `approvals` row. "Rejected without an approval" means exactly this case. The summary is the one the server writes for a request.
- **One transaction.** Under the session lock the server checks the case, the view and its revision, the card, its action, a live request for the same action and the rules of a request. It then writes the row, replaces the card and appends one audit row `action.declined` (details `{actionId}`; the reason stays out). If the card can't be replaced, nothing is stored and the answer is `409`, because an approval could still follow.
- **Who.** Everyone who sees the case: the assigned `tier1`, and `tier2` and `manager`. An `admin` gets `403`; a hidden case and one of another organization are `404`. A rejection has no effect outside CaseLens, so there is no limit and no second person.
- **Refusals.** A closed case, an old revision, an action already requested and one the server would not take answer `409`, a reason that is not 1 to 500 characters after trimming `400`. They write no action, no audit row and no view change.
- **Repeats.** `clientEventId` is the idempotency key: the same request answers the stored row, another one under the same key `409`.
- **No run.** Nothing starts by itself. The next run gets the rejection as a `decision_note` block with `rejectedBy: 'reviewer'` and the sentence that a person rejected the proposal and nothing was requested or ran. The reason stays inside `untrusted()`. The five most recent rejections are given, as before.
- **The card.** The server replaces it with a `Text` that says who rejected what, when and why. The web shows that text as the decision of a person, with the margin "Decided by a person", only when a stored action proves it: element, time, summary and reason have to match. A text of the same form without such a record is shown neither as the agent's nor as a decision. The renderer is unchanged; the web replaces its `Text` component through the exported registry.
- **The sentence about the next run** is shown only while no run started after the rejection and it is among the five that a run is given.
- **Failures.** The dialog stays open until the server has stored the rejection, and keeps the reason to copy when it did not, also for the `404` of an API that does not know the route.
- **Other tabs.** An idle event stream is closed, so the page reads the session's actions every 15 seconds while a proposal can still be decided. A changed list makes it follow the log.
- **Log and replay.** The log keeps the original view and then the replacement. The timeline names the replacement "Rejected the proposal: …", by the person.

### Known limits

- Another tab shows a rejection after up to 15 seconds, and later when the browser slows a tab in the background. The read costs four requests a minute for each open case with a proposal that can still be decided.
- With the model switched off, a run calls no model, so the agent is told by the first run that does. The page can't know this in advance.
- A `DraftEditor` has no Reject, and the route refuses it with `404`.
- The same proposal may be made again by a later run, and can then be requested or rejected again.

## Status note (2027-01-01): the words of a card and the confirmation of a reply (U4)

The rules of this ADR stay. The card texts that an earlier note lists as shown between the click and the answer are gone: a card says "Nothing is done until the result is shown." A reply still runs at once on the server, and the web app now asks before it sends one ([ADR 0009](0009-frontend-stack.md), amendment of the same day).
