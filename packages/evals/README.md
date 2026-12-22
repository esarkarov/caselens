# @caselens/evals

Offline agent evaluation.

- **May import:** `@caselens/agent`, `@caselens/catalog`, `@caselens/fixtures`, `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Status:** `src/index.ts` exports only a `PACKAGE_NAME` marker used by wiring smoke tests; the package holds one eval case (below) and no runner yet.
- **Eval cases:** `src/account-access.test.ts` runs the fake runner's `escalate` scenario on the HG-1003 fixtures and checks that the agent reads the sensitive account history, offers an escalation and no refund, and keeps every sensitive value out of the reply draft. It runs under `pnpm test`, without the Phase 7 runner.
- **Planned contents (Phase 7):** a labeled dataset, deterministic graders, template and restricted-catalog baselines, three repeats per case and a report, on the fake runner, in slice P7-S9a; the first live run and the judge in P7-S9b and P7-S9c. Live runs are manual only, on the owner's machine with a hard budget ([ADR 0014](../../docs/adr/0014-phase-7-security-observability.md), D6b).
