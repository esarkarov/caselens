# @caselens/contracts

Single source of truth for cross-boundary shapes. Every shared type is inferred from a Zod schema here; hand-written duplicate interfaces elsewhere are not accepted in review.

- **May import:** `zod` only.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Planned contents:** Zod schemas and inferred types, SSE event envelopes, commands, error codes, roles (`tier1`, `tier2`, `manager`, `admin`), limits (Phase 2).
