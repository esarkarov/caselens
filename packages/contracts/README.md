# @caselens/contracts

Single source of truth for cross-boundary shapes. Every shared type is inferred from a Zod schema here; hand-written duplicate interfaces elsewhere are not accepted in review.

- **May import:** `zod` only. No React, database, SDK or side effects.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Contents:** prefixed ids (`newId`), `Role` and `Principal`, the error envelope and its codes, cursor paging, `OrganizationSettings`, request/response schemas for health, `/me`, cases, policies and dataset pages, `CaseSummary`, and the `conflict` and `too_many_requests` error codes.
- **Generative UI (Phase 3):** `SCHEMA_VERSION`, `LIMITS`, `ElementId` (with `RESERVED_ELEMENT_IDS`), `JsonPointer`, `BoundedJsonValue`, `Condition`, `Element`, `Surface`, `SurfaceOp` (`upsert | remove | setState`), `SurfacePatch`, `ActionId`/`ActionRef` (ids only; no registry), `EventRoute` and the `Interaction` payload the renderer dispatches. The rules that use these schemas (graph checks, per-component props, the reducer) live in `@caselens/catalog`.
- **Frozen at Gate A (v1):** the surface, patch and interaction schemas. Breaking changes need a new `schemaVersion` ([ADR 0008](../../docs/adr/0008-generative-ui-runtime.md)).
- **Runs (Phase 4):** `RunStatus`, `AgentPhase`, `RunPhase`, `RunErrorCode`, `RunBudgets`, `ToolName` and `PHASE_TOOLS`, `ReadToolResult` (with `READ_PREVIEW_MAX_ROWS`), `SurfaceToolResult`/`SurfaceIssue`, and the event payload schemas with the `ServerEvent` union (`run.started`, `run.phase`, `text.delta`, `tool.started`, `tool.finished`, `surface.snapshot`, `surface.patch`, `run.finished`, `run.error`, `run.cancelled`).
- **Sessions and runs (Phase 5):** `Session`, `SessionParams`, `CaseSessionResponse`, `Run`, `RunParams`, `RunResponse`, `StartRunRequest`, `StartRunResponse`, `Message`, `SessionSnapshot`, `SequencedEvent`, `EventSeq` and `EventStreamQuery` ([ADR 0011](../../docs/adr/0011-sse-gateway.md)).
- **Actions (Phase 6, S3):** `ActionRecordId` (prefix `act`), `ActionStatus`, `ACTION_ARGS` (strict argument schemas per action), `DenialReason`, `PersonRef`, `ActionRequest`, `ActionRecord`, `ActionResponse`, `ActionOffer`, `SessionActionsResponse`, the `action_denied` error code and the `action.result` event ([ADR 0013](../../docs/adr/0013-actions-and-approvals.md#gate-a-approval)).
- **Approvals (Phase 6, S4):** `ApprovalId` (prefix `apr`), `ApprovalStatus`, `ListApprovalsQuery` (status `pending` by default), `ApprovalItem`, `ListApprovalsResponse`, `ApprovalParams`, `ApprovalDecisionRequest` (`approve` with an optional reason, `reject` with a required one, at most 500 characters) and the `approval.updated` event. `ActionRecord.approval` uses `ApprovalId` and `ApprovalStatus`.
- **Log and audit (Phase 6, S9):** `LogQuery` (`after`, at most 200 entries a page, 100 by default), `LogEntry` (a `SequencedEvent` with `createdAt`), `LogResponse`, `ListAuditQuery` (filters `type`, `actor`, `sessionId`, `from`, `to`), `AuditEntry` (`actor` is `null` when the system acted) and `ListAuditResponse`.
- **Usage (Phase 6, S10a):** `UsageQuery` (`from` included and `to` excluded, both required UTC days, at most 92 days apart), `UsageRow` (runs, tokens and `costMicros` of one person and day; `costMicros` is `null` when any run it covers has no cost) and `UsageResponse` (`rows`, at most 5,000, and `totals`; no paging).
- **Members (Phase 6, S10b):** `Member` (`id` 1 to 128 characters, `userId`, `name` at most 200, `email` at most 320, `role`), `ListMembersResponse` (`members`, at most 500; no paging), `MemberParams` (`id`), `UpdateMemberRequest` (a strict `{role}`) and `MemberResponse` (`member`).

## Money

Amounts are integer **minor units** plus an **ISO 4217** code: `Money = { amountMinor, currency }`. Floats and formatted strings are never used. `MinorAmount` is a non-negative safe integer. Policy limits (`refundApprovalLimitMinor`) are minor units in the organization's currency.

Limitation: `CurrencyCode` accepts only `USD`, `EUR` and `GBP`. All three have 2 minor digits (`CURRENCY_MINOR_DIGITS`). A currency with 0 or 3 minor digits needs a per-currency exponent table first. Details: [ADR 0007](../../docs/adr/0007-phase-2-backend.md#money).
