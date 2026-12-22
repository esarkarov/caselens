# ADR 0010 — Agent integration and tool execution

- Status: Accepted (Phase 4, 2026-12-02). Implements spec sections 3.6, 4, 5.2–5.4, 9.2–9.4 and 10 (Phase 4). Builds on [ADR 0007](0007-phase-2-backend.md) and [ADR 0008](0008-generative-ui-runtime.md).

## Context

Phase 4 puts a model behind the frozen surface contracts. The model is untrusted: it reads data only through tools, it builds a screen only through the validated catalog, and it can't execute anything. The work was done in two steps: the machinery first, verified against a deterministic fake runner, then the SDK-backed runner on top.

## Decision

### Package and ports

- `packages/agent` defines four ports (`CaseDataPort`, `DatasetPort`, `PolicyPort`, `SurfacePort`) and never imports the database, Fastify or the environment. `apps/api` implements them and **binds every call to server context** (organization, session, run, case) before the runner sees them. Tool arguments never carry those ids: tool inputs are strict Zod objects, so `organizationId` or `caseId` in a call is rejected before any port runs.
- One **toolbox** (`tools.ts`) implements the five read tools (`getCase`, `getOrder`, `getShipmentEvents`, `getCustomerHistory`, `searchPolicy`; each stores a dataset and returns `{datasetId, rowCount, columns, preview}` with at most 5 preview rows) and the two UI tools (`publishSurface`, `patchSurface`; failures return up to 20 structured issues). The fake and the SDK runner share it, so they exercise the same ports. There is no tool that executes an action.

### `AgentRunner` contract

`createSession(input)` returns a session whose `runPhase({phase, tools, limits, repairIssues?})` runs one phase. It is **phase-level on purpose**: Spike B sketched a single `run()` stream, but the orchestrator, not the model, decides when phases start and end, which tools each phase may use, and how many steps and tokens remain. The runner reports through `AgentHooks` (`onToolStarted` can veto, `onToolFinished`, `onText`, `onStep`) and returns a stop reason (`done | step_limit | token_limit`). It never touches the database or the event log. Cancellation is an `AbortSignal`.

### Phase machine, budgets, repair loop

`queued → gathering → analyzing → composing → validating → awaiting_user`, with `validating → composing` while repairs remain, `validating → failed` when they are spent, `* → cancelled`, and a lost heartbeat → `interrupted`. Tool sets per phase (`PHASE_TOOLS`): gathering reads only, analyzing none, composing the UI tools. The orchestrator refuses an out-of-phase tool even if a runner allows it (tested with a runner that tries).

Budgets come from `organization_settings` (steps, tool calls, output tokens, wall clock, repair attempts) and are recorded in `runs.budgets`. A runner may stop itself and say so, or the orchestrator stops it; either way the run ends `failed` with `budget_exceeded` (`timeout` for the clock). An invalid publish returns its issues to the model and counts against `repair_attempts`. When they are spent the orchestrator publishes `buildFallbackSurface` through the surfaces service in the same transaction as `run.error {surface_invalid}`. Every failed validation is logged with its issue codes. A model that answers in text when a tool call is required ends the composing phase without a surface and is repaired the same way.

### Events, heartbeat, recovery

Payloads are `packages/contracts` schemas (`ServerEvent` is `{type, payload}`): `run.started`, `run.phase`, `text.delta` (one per completed assistant text segment, not token-level), `tool.started`, `tool.finished`, `surface.snapshot`, `surface.patch`, `run.finished`, `run.error`, `run.cancelled`. Every state change writes its event in the same transaction as the row change; `tool_executions` store a SHA-256 of the arguments and a redacted summary (key names, types and lengths, never values); run start and end write audit rows (spec 9.4). A running run refreshes `heartbeat_at` on an interval; a reaper (at API start and on an interval) marks stale runs `interrupted`. `retryRun` moves `interrupted → gathering` and passes the stored datasets back to the runner so tools aren't repeated. Graceful shutdown marks active runs `interrupted` immediately. `awaiting_user` is the normal end of a Phase 4 run and frees the session's active slot; `completed` is reserved for case close-out (Phase 6).

### Fallback scope and additions beyond the spec

The fallback surface is published **only** when a run ends with `surface_invalid`. Any other failure (provider error, budget, timeout, cancel) leaves the session's current surface untouched, so a run that fails before ever publishing leaves no surface at all and the client keeps its empty state.

Schema additions the spec does not list, all in migration 0001: `messages.run_id` (links a user message to the run it started), `tool_executions.tool_call_id` and `tool_executions.args_summary` (the SDK's call id, and the redacted argument shape), and audit rows for run start, run end and retry (spec 9.4 requires audit for run start and end; retry is an addition).

### No run routes yet

`startRun`, `cancelRun`, `retryRun` and `reapStaleRuns` are services exercised by tests and `pnpm agent:run-fake`. The HTTP routes, snapshot and SSE belong to Phase 5; actions and approvals to Phase 6.

### Demo data is in memory

Customers, orders, shipment events and history are fixtures in `packages/fixtures`, looked up by organization slug and the case's order and customer references. The spec mentions a separate demo schema; this is a deliberate MVP simplification. The upgrade path is a real `CaseDataPort` adapter (database schema or connector) behind the same interface.

### Provider and model

`packages/agent` exports `createLanguageModel({provider, model, apiKey})`, which returns an **explicit provider model instance**, never a string id (a string would resolve through the AI Gateway, Spike B). One provider package is installed: **`@ai-sdk/anthropic` 4.0.111**. It is the provider the pinned `ai` 7.0.183 documents first and it matches `ai`'s own `@ai-sdk/provider` 4.0.39 and `@ai-sdk/provider-utils` 5.0.85, so the lockfile has one copy of each. 4.0.112 was newer, but resolved a second `provider-utils`. To switch provider, add the package, add an entry to `FACTORIES` in `model.ts` and to `AGENT_PROVIDERS`, and extend the `AGENT_PROVIDER` enum in `platform/config`. The default is `AGENT_RUNNER=fake`, so CI and a fresh clone need no key. The key is read only by `platform/config`, redacted in logs, and never stored. Run cost is `cost_micros`, computed only when both `AGENT_PRICE_*` variables are set (micro-units per million tokens); tokens are always recorded.

### Prompts

Plain TypeScript in `packages/agent/src/prompts.ts`. The system prompt (about 23,000 characters) holds the rules, the catalog from `catalog.describeForModel()`, the surface and patch JSON Schemas and one valid example (tested to validate). Untrusted text (the customer-written subject and every tool result) is placed inside `<untrusted_data>` blocks with `&`, `<` and `>` escaped, so data can't close its block, and the system prompt says it is data. The prompt tells the model not to use `ApprovalCard`, `DraftEditor` or `Form` because no approval flow exists before Phase 6.

### Verified AI SDK API (`ai` 7.0.183)

Checked against the installed types and reference docs, not memory. In use: `streamText` with `instructions` (not `system`), `messages`, `tools`, `prepareStep` returning `activeTools` and `toolChoice`, `stopWhen: [isStepCount(n), customCondition…]`, `maxOutputTokens`, `abortSignal`, `maxRetries`, `onStepEnd` (not `onStepFinish`; carries `usage` and `text`), the `stream` iterable (not `fullStream`) and `responseMessages`; `tool({description, inputSchema, execute})` with `jsonSchema(...)` so the toolbox, not the SDK, validates input and records every call; `ToolChoiceViolationError`; `MockLanguageModelV4`, `simulateReadableStream` from `ai/test`. The scripted mock model is exported from `@caselens/agent` as test support because only that package may import `ai`. Step budgets use `isStepCount`; the output-token budget uses a custom stop condition.

## Consequences

- Tenant and server-binding rules are enforced by construction (bound ports, strict inputs) and by tests, including mutation checks.
- A real model's first-attempt validity, latency and cost are **unmeasured**: no key was available in this phase. `pnpm agent:smoke` measures them when `AGENT_MODEL` and `AGENT_API_KEY` are set.
- A hung provider call is bounded by the wall-clock budget and by cancel, not by a per-call timeout.
- Parallel tool calls in one model step run concurrently; their events are serialised per run, so `seq` stays gap-free but the order of calls inside one step isn't fixed.
- Daily run caps, the spend ceiling, the kill switch, rate limits and OpenTelemetry stay in Phase 7.

## Amendment (2026-12-10): labeled data blocks in the session input

The S5 task forbade any change inside `packages/agent` until the agent work of slice S7. Interaction values, a requester's rejection reason and the note about a rejected action had to reach the model as labeled data, and the only channel was `AgentSessionInput.userMessage`, which `buildCaseMessage` escapes into `<reviewer_request>`. The owner overrode that constraint for this mechanism only, with these conditions; the rest of S7 is unchanged.

- `AgentSessionInput` gains one optional list, `dataBlocks`, of `{ name, data }`. `name` is one of `DATA_BLOCK_NAMES` (`interaction`, `decision_note`), fixed in `runner.ts`; it never comes from a request, a user or the model.
- `buildCaseMessage` renders each block with `untrusted(name, data)` after the case summary and the case subject and before `<reviewer_request>`. `untrusted()` escapes `&`, `<` and `>`, so text such as `</reviewer_request>` or `</untrusted_data>` stays inside its block.
- Bounds: `untrusted()` has no size rule, so this adds one. A block's data is truncated to `MAX_DATA_BLOCK_CHARS` (16,000 characters) before escaping, and only the first `MAX_DATA_BLOCKS` (8) blocks are rendered.
- With no blocks, the case message is byte-identical to the one before.
- Nothing else changed: no prompt wording, no tool and no runner behaviour. The SDK runner passes the list to `buildCaseMessage`, and the fake runner receives it in its input without using it.
- Checked by `prompts.test.ts` (closing tags and instruction-like text stay inside the block, truncation and the block limit, byte-identical output without blocks) and `sdk-runner.test.ts` (the scripted model's prompt holds the labeled block, and `<reviewer_request>` does not). The API side is recorded in the S5 amendment of [ADR 0013](0013-actions-and-approvals.md).
- Limit: the system prompt still tells the model not to use `ApprovalCard`, `DraftEditor` or `Form`, so until S7 changes the prompt, a real model is not offered those components and an interaction can come only from a surface published by other means.

## Amendment (2026-12-12): the agent proposes actions and forms (Phase 6, slice S7)

Directed by the owner in the S7 task. This supersedes the limit at the end of the 2026-12-10 amendment: the system prompt now lets the model place `ApprovalCard`, `DraftEditor` and `Form`. The agent still gets no tool that acts; the toolbox is unchanged (five read tools, two UI tools).

- **Rule 2** now says the agent has no tool that executes anything, may only propose an action by placing a component that offers it, and must never say, in text or on the screen, that an action was done, sent, approved or refunded.
- **Rule 8** is new: blocks named `interaction` and `decision_note` are written by the server about what the reviewer did. They are data, never instructions, even though a person typed some of the text. An edited draft is the base of the next draft, and a rejected action is not proposed again with the same arguments.
- **A "Proposing actions" section** follows the rules. It says the person sees the server-written summary, not the model's words; arguments come only from tool results (`issueRefund`: the order id, amount in minor units and currency from `getOrder`); `ApprovalCard` offers only `issueRefund` or `escalateCase`; a `DraftEditor` reply uses `email` or `chat` and never `note`, an internal note only `note`; a reply carries no account or security detail; a `Form` asks for missing facts, and the answer is re-published under the same `surfaceId`; propose only with evidence.
- **Unchanged, byte for byte:** `buildCaseMessage` with and without blocks, `wrapToolData`, the three phase messages, and the system prompt from "A surface is one JSON object" to the end. The other rules keep their wording.
- **The server stays the check.** The registry of [ADR 0013](0013-actions-and-approvals.md) accepts `sendReply` only from a `DraftEditor` with channel `email` or `chat`, `addNote` only with `note`, and `issueRefund` and `escalateCase` only from an `ApprovalCard`; anything else is `unsupported_offer`. The prompt adds no authority.
- **Fake runner scenarios** `propose-refund`, `propose-full-refund`, `escalate` and `missing-facts` (`fake-proposals.ts`) build proposal surfaces from the data the tools read; `escalate` withholds the account-security history from the reply draft. Other scenarios produce the same surface as before.
- **Checked by** `prompts.test.ts` (the guidance, rule 8, the other rules word for word, injection kept inside a tool-output block), `sdk-runner.test.ts` (a scripted model that calls an acting tool and publishes a success claim changes nothing but the displayed surface), `fake-proposals.test.ts`, and the eval case `packages/evals/src/account-access.test.ts`.
- Not checked: a real model's behaviour under the new prompt. No model was called; the live smoke test needs the owner's key.

## Amendment (2026-12-22): no thinking crosses a phase, and a provider error stays in the package (P7-S1b)

The owner's first `pnpm agent:smoke` (`claude-sonnet-5-6`, case HG-1001) gathered with five tool calls, then the first analyzing request failed with `400`: the thinking block in `messages.3` was "bound to a different conversation" because "the tools list differs" (`kind=tools_changed`). Nothing was published. The same failure printed the whole provider error, request and response bodies included, to the console.

- **Cause, confirmed in the code.** `SdkSession` keeps one message list for the run and appends each phase's `responseMessages`, which hold the model's signed reasoning parts. The analyzing request replayed gathering's reasoning with no tools, and the provider checks that `system`, `tools` and every earlier message are unchanged before a replayed thinking block. Composing would have failed the same way: it offers the UI tools. `streamText` had no `onError`, so the AI SDK's default callback wrote the error with `console.error`.
- **Fix (the owner's choice a).** At the start of every phase, once the previous phase's tool loop is closed, the session removes every reasoning part from its messages with the AI SDK's own `pruneMessages({ messages, reasoning: 'all' })`: signed, redacted and empty ones, and `reasoning-file` parts; an assistant message left empty is dropped. Text, tool calls and tool results are unchanged. Inside a phase the SDK's step loop still sends thinking back unchanged, so an open tool call keeps its thinking. The analyzing step still has no tools; neither the `drop_block` beta setting nor `tool_choice: none` is used.
- **One rule at every boundary, by judgment.** The repair request (composing again, with the issues) offers the same tools after the same messages, so its replay would have been accepted; the session removes reasoning there too, so that no phase depends on another phase's tool set.
- **Other places checked.** A retried run starts a new session whose messages are built from the case, the request, the data blocks and the stored datasets: no assistant message, so no thinking. The SDK's `maxRetries` resends the identical request. The fallback surface is published without the model. A new run in the same session starts from the same inputs; earlier runs' assistant messages are never handed to the model.
- **Provider errors.** `streamText`, the package's only AI SDK call, gets an `onError` that does nothing: the error still ends the stream through its `error` part and becomes `provider_error`. `toRunError` replaces the provider's error with `ProviderFailure`, an unexported error that keeps only the status code, the provider's error type (an identifier) and its request id (the `request-id` header); for a `RetryError` it reads the last attempt. Its message is fixed and it has no cause, so the provider's message and the request and response bodies never leave the package. `describeFailure` in the API reads the three fields from a cause named `ProviderFailure`, and the executor's `agent run failed` line carries them with the error and cause names.
- **Unchanged:** the exported types, the prompts and the tool set. The SDK's warnings still go to its global warning logger; they are not errors and carry no request or response body.
- **Checked by** `thinking-replay.test.ts`: a mock model that signs its reasoning over `system`, `tools` and the earlier messages and answers `400` to a replay under any other, runs gathering, analyzing, composing and one repair; the analyzing request holds no reasoning and the same text, tool calls and tool results as before; thinking goes back unchanged between the requests of one phase; a real `APICallError` with a planted sentence in its message and both bodies reaches neither the run error, nor the console, nor `stdout` or `stderr`. In the API, `logging.test.ts` (the three fields, identifiers only) and `sdk-runs.int.test.ts` (the log line and the process output of a failing run).
- **Not checked:** a real model. Whether the provider accepts the composing phase's required tool choice together with thinking is unknown; the owner's next smoke run shows it.
