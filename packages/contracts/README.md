# @caselens/contracts

Single source of truth for cross-boundary shapes. Every shared type is inferred from a Zod schema here; hand-written duplicate interfaces elsewhere are not accepted in review.

- **May import:** `zod` only.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 2 status:** prefixed ids (`newId`), `Role` and `Principal`, the error envelope and its codes, cursor paging, `OrganizationSettings` with defaults, and request/response schemas for health, `/me`, cases, policies and dataset pages.
- **Planned contents:** surface, patch-op and event-payload schemas (Phases 3 and 5), commands.
