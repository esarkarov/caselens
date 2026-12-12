# @caselens/evals

Offline agent evaluation.

- **May import:** `@caselens/agent`, `@caselens/catalog`, `@caselens/fixtures`, `@caselens/contracts`.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Phase 1 status:** shell only — exports a `PACKAGE_NAME` marker used by wiring smoke tests.
- **Eval cases:** `src/account-access.test.ts` runs the fake runner's `escalate` scenario on the HG-1003 fixtures and checks that the agent reads the sensitive account history, offers an escalation and no refund, and keeps every sensitive value out of the reply draft. It runs under `pnpm test`, without the Phase 7 runner.
- **Planned contents:** Dataset runner, graders, reports (Phase 6).
