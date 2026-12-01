# @caselens/contracts

Single source of truth for cross-boundary shapes. Every shared type is inferred from a Zod schema here; hand-written duplicate interfaces elsewhere are not accepted in review.

- **May import:** `zod` only. No React, database, SDK or side effects.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Contents:** prefixed ids (`newId`), `Role` and `Principal`, the error envelope and its codes, cursor paging, `OrganizationSettings`, request/response schemas for health, `/me`, cases, policies and dataset pages, and `CaseSummary`.
- **Generative UI (Phase 3):** `SCHEMA_VERSION`, `LIMITS`, `ElementId` (with `RESERVED_ELEMENT_IDS`), `JsonPointer`, `BoundedJsonValue`, `Condition`, `Element`, `Surface`, `SurfaceOp` (`upsert | remove | setState`), `SurfacePatch`, `ActionId`/`ActionRef` (ids only; no registry), `EventRoute` and the `Interaction` payload the renderer dispatches. The rules that use these schemas (graph checks, per-component props, the reducer) live in `@caselens/catalog`.
- **Frozen at Gate A (v1):** the surface, patch and interaction schemas. Breaking changes need a new `schemaVersion` ([ADR 0008](../../docs/adr/0008-generative-ui-runtime.md)).
- **Not yet:** SSE event payloads, commands and agent tool schemas (Phase 5).

## Money

Amounts are integer **minor units** plus an **ISO 4217** code: `Money = { amountMinor, currency }`. Floats and formatted strings are never used. `MinorAmount` is a non-negative safe integer. Policy limits (`refundApprovalLimitMinor`) are minor units in the organization's currency.

Limitation: `CurrencyCode` accepts only `USD`, `EUR` and `GBP`. All three have 2 minor digits (`CURRENCY_MINOR_DIGITS`). A currency with 0 or 3 minor digits needs a per-currency exponent table first. Details: [ADR 0007](../../docs/adr/0007-phase-2-backend.md#money).
