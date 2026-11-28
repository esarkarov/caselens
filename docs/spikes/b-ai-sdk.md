# Spike B — Vercel AI SDK (v7) feasibility

Date: 2026-11-29. Status: complete. Proof: [`b-ai-sdk/ai-sdk-feasibility.test.ts`](b-ai-sdk/ai-sdk-feasibility.test.ts).

## Question

Can the AI SDK give us everything the AgentRunner needs while staying entirely inside `packages/agent`? The required capabilities are: tool definitions, a bounded multi-step tool loop, per-step tool selection, provider configuration, text and tool streaming, cancellation, usage reporting, and a deterministic fake model.

## Method

1. Read the official docs that ship inside the installed package (`node_modules/ai/docs/03-ai-sdk-core/15-tools-and-tool-calling.mdx`, `55-testing.mdx`, `45-provider-management.mdx`) and the type declarations of `ai@7.0.183`.
2. Wrote a Vitest file that uses only `MockLanguageModelV4` (no network, no API keys). It was placed temporarily in `packages/agent/src/`, where `pnpm typecheck` (strict TS 6), typed ESLint and `vitest run` were run against it. It was then moved to `docs/spikes/b-ai-sdk/`, so the package contains no spike code.

## Confirmed

All of the following come from the installed `ai@7.0.183` types and docs. The proof file typechecks, has 0 lint errors and passes all 3 tests.

| Capability              | API (v7)                                                                                                                                                                                          | Evidence                                                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Define a tool           | `tool({ description, inputSchema: z.object(...), execute })` from `ai`                                                                                                                            | Proof test 1                                                                                                                                                   |
| Multi-step loop         | `generateText` / `streamText` with `tools` and `stopWhen`                                                                                                                                         | 2 steps executed                                                                                                                                               |
| Stop conditions         | `isStepCount(n)`, `hasToolCall(...names)`, `isLoopFinished()`. Arrays combine with OR. **v7 renamed `stepCountIs` to `isStepCount`.**                                                             | `hasToolCall('proposeSurface')` stopped the loop before the 3rd mocked step                                                                                    |
| Per-step tool selection | `prepareStep: ({ stepNumber, steps, messages, model }) => ({ activeTools, toolChoice, … })`                                                                                                       | `model.doGenerateCalls[i].tools` was `['readCase']` then `['proposeSurface']`; `toolChoice` was `required` then `{ type: 'tool', toolName: 'proposeSurface' }` |
| Tool choice             | `toolChoice: 'auto' \| 'none' \| 'required' \| { type: 'tool', toolName }`                                                                                                                        | Same test                                                                                                                                                      |
| Streaming               | `streamText(...).stream` (async iterable of parts: `text-delta`, `tool-call`, `tool-result`, `finish`, …) plus `await result.text`. **`fullStream` is deprecated in v7** (typed lint flagged it). | Proof test 2                                                                                                                                                   |
| Cancellation            | `abortSignal` setting is forwarded to the model's `doGenerate(options.abortSignal)`. With `maxRetries: 0` the abort rejects the call.                                                             | Proof test 3                                                                                                                                                   |
| Usage                   | `result.usage` aggregates over all steps (`inputTokens`, `outputTokens`, …). **`totalUsage` is deprecated in v7.**                                                                                | 2 steps × 10 input tokens = 20                                                                                                                                 |
| Deterministic fake      | `MockLanguageModelV4` and `mockValues` from `ai/test`; `simulateReadableStream` from `ai`                                                                                                         | All 3 tests                                                                                                                                                    |
| Provider configuration  | Pass a provider model instance (`model: provider('model-id')`). `createProviderRegistry` and `customProvider` are exported.                                                                       | Types + `45-provider-management.mdx`                                                                                                                           |
| Isolation               | Only `packages/agent` declares `ai`. `ai-sdk-only-in-agent` in `pnpm check:boundaries` rejects imports from anywhere else (fixture-tested).                                                       | Spike E                                                                                                                                                        |

## Assumed / unverified

- Behaviour against a real provider (latency, real tool-call JSON, real token counts). No provider package is installed, and no network calls were made.
- `ai` depends on `@ai-sdk/gateway`. Our understanding from the docs is that a plain **string** model id resolves through the global default provider (the Vercel AI Gateway). This was not exercised. **Rule for Phase 4:** always pass an explicit provider model instance and never a string id, so no traffic goes to an unintended gateway.
- Streaming tool-input deltas (`tool-input-*` parts) were not exercised.

## Limitations

The mock model doesn't simulate provider-side abort semantics. Our test only proves that the signal is propagated.

## Decision

Feasible. The AI SDK stays inside `packages/agent`; `apps/api` sees only the port. Proposed minimal shape, to be implemented in Phase 4 with types derived from `@caselens/contracts`:

```ts
export interface AgentRunner {
  run(input: AgentRunInput, options: { signal: AbortSignal }): AsyncIterable<AgentEvent>;
}

export interface AgentRunInput {
  runId: string;
  organizationId: string;
  caseId: string;
  ports: { caseData: CaseDataPort; policy: PolicyPort; dataset: DatasetPort };
  limits: { maxSteps: number; maxOutputTokens: number };
}

// AgentEvent is a Zod discriminated union in contracts, e.g.
// phase-changed | tool-called | tool-result | surface-proposed | usage | completed | failed
```

Phases map onto `prepareStep` (`activeTools` plus `toolChoice` per phase). Termination uses `stopWhen: [isStepCount(limits.maxSteps), hasToolCall('proposeSurface')]`. The repair loop validates the proposed surface with `@caselens/catalog` and re-prompts on validation failure. The fake runner is a `MockLanguageModelV4` scripted with `mockValues`.

## Impact on the PRD

None. Spec wording that says "maxSteps" or "stepCountIs" should use the v7 names `stopWhen` / `isStepCount`, `stream` (not `fullStream`) and `usage` (not `totalUsage`).
