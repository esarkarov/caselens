# @caselens/fixtures

Synthetic, non-personal support data for development, tests and evals. Pure data: no database, network or production code paths.

- **May import:** `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 2 contents:** `ORGANIZATIONS`, two synthetic organizations (`harbor-goods` with all four roles, `pine-street` with an admin and a tier 1 agent). Each has six cases with varied type, status and assignee plus an `external_ref`, and one active policy version with four clauses and `DEFAULT_POLICY_LIMITS` (refund approval up to 50.00 / 500.00 / 5,000.00 for tier 1 / tier 2 / manager; admin none). E-mail addresses use reserved `.example` domains.
- **Seeding:** `pnpm db:seed` (in `apps/api`) loads this data. Spec 7.3 has no `fixtures → db` edge, so this package never writes to the database itself.
- **Planned contents:** synthetic customers, orders and shipment events behind `CaseDataPort`, and labeled cases for evals (later phases).
