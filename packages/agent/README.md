# @caselens/agent

Agent orchestration behind the `AgentRunner` port. The only package allowed to import the AI SDK (`ai`, `@ai-sdk/*`). Case data reaches it only through ports injected by `apps/api`.

- **May import:** `@caselens/catalog`, `@caselens/contracts`, `ai`, `@ai-sdk/*`, `zod`. Never `@caselens/db`, `fastify`, `pg` or `drizzle-orm`, and it never reads environment variables.
- **Public entry:** `src/index.ts` only (exported as `.`). Deep imports are rejected by `pnpm check:boundaries`.
- **Ports** (`ports.ts`): `CaseDataPort`, `DatasetPort`, `PolicyPort`, `SurfacePort`. The host binds them to the run's organization, session, run and case before the runner sees them, so tool arguments never carry those ids.
- **Runner contract** (`runner.ts`): `AgentRunner.createSession(input)` returns a session whose `runPhase(request)` runs one phase. The orchestrator in `apps/api` decides when phases start and end, which tools each phase may use, and the remaining step and token limits. The runner reports tool events, text, token usage and a stop reason through `AgentHooks`; it never touches the database or the event log.
- **Toolbox** (`tools.ts`): the five read tools and the two UI tools with strict Zod inputs, shared by every runner. Unknown keys such as `organizationId` or `caseId` are rejected before any port is called.
- **Fake runner** (`fake-runner.ts`): deterministic, no network. Scenarios: `happy`, `repair`, `invalid`, `tool-failure`, `slow`, `stall`, `runaway`. It calls the same ports and toolbox the SDK runner will use.
- **SDK runner** (`sdk-runner.ts`): `createSdkRunner({model, name})` runs each phase with `streamText` (`prepareStep` activeTools and toolChoice, `stopWhen` with `isStepCount` plus surface-accepted and output-budget conditions, `abortSignal`, `onStepEnd` for usage and text). Budget stops are returned as `step_limit` or `token_limit`, never swallowed.
- **Provider** (`model.ts`): `createLanguageModel({provider, model, apiKey})` returns an explicit model instance (`@ai-sdk/anthropic`). `estimateCostMicros` computes cost only when prices are given.
- **Prompts** (`prompts.ts`): system rules, catalog JSON Schemas from `describeForModel()`, and `untrusted()` blocks for customer and tool text. `AgentSessionInput.dataBlocks` carries server-written context (`interaction`, `decision_note`, the only names in `DATA_BLOCK_NAMES`); `buildCaseMessage` renders each in its own `untrusted()` block before `<reviewer_request>`, at most 8 blocks of 16,000 characters ([ADR 0010 amendment](../../docs/adr/0010-agent-integration.md#amendment-2026-12-10-labeled-data-blocks-in-the-session-input)).
- **Test support:** `scriptedModel`, `hangingModel` and `failingModel` (AI SDK mock models) are exported so `apps/api` tests can drive the SDK runner without importing `ai`.
- Design: [ADR 0010](../../docs/adr/0010-agent-integration.md).
