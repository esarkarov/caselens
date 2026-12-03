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
