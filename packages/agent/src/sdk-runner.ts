import { UI_TOOLS, type AgentPhase, type RunUsage, type ToolName } from '@caselens/contracts';
import { isStepCount, jsonSchema, pruneMessages, streamText, tool, wrapLanguageModel } from 'ai';
import type {
  JSONSchema7,
  LanguageModelMiddleware,
  ModelMessage,
  StopCondition,
  ToolSet,
} from 'ai';
import { z } from 'zod';

import { nextRequestPassesBudget } from './input-budget';
import type { AgentLanguageModel } from './model';
import { buildCaseMessage, buildPhaseMessage, buildSystemPrompt, wrapToolData } from './prompts';
import { ProviderFailure } from './provider-failure';
import {
  AgentRunError,
  MODEL_WARNING_CODES,
  type AgentRunner,
  type AgentSession,
  type AgentSessionInput,
  type ModelWarningCode,
  type PhaseOutcome,
  type PhaseRequest,
} from './runner';
import { TOOL_DEFINITIONS, createToolbox, modelView, type Toolbox } from './tools';

export interface SdkRunnerOptions {
  readonly model: AgentLanguageModel;
  readonly name: string;
  readonly maxRetries?: number;
}

const DEFAULT_RETRIES = 1;

type StreamResult = Awaited<
  ReturnType<Parameters<NonNullable<LanguageModelMiddleware['wrapStream']>>[0]['doStream']>
>;
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never;

const TOOL_CALL_PARTS: ReadonlySet<string> = new Set([
  'tool-input-start',
  'tool-input-delta',
  'tool-input-end',
  'tool-call',
]);

/**
 * Holds a response's tool calls until it finishes. A response cut off by the output limit loses
 * them: the SDK runs none but would keep them in the history without a result, which the next
 * request cannot carry. The response's usage is reported first, while nothing of it has run, so a
 * run stopped during one of its tool calls still counts its tokens.
 */
const holdCallsUntilFinish = (
  onUsage: (usage: RunUsage) => Promise<void>,
): LanguageModelMiddleware => ({
  wrapStream: async ({ doStream }) => {
    const result = await doStream();
    const held: StreamPart[] = [];
    const stream = result.stream.pipeThrough(
      new TransformStream<StreamPart, StreamPart>({
        async transform(part, controller) {
          if (TOOL_CALL_PARTS.has(part.type)) {
            held.push(part);
            return;
          }
          if (part.type === 'finish') {
            await onUsage({
              inputTokens: part.usage.inputTokens.total ?? 0,
              outputTokens: part.usage.outputTokens.total ?? 0,
            });
            const calls = held.splice(0);
            if (part.finishReason.unified !== 'length') {
              for (const call of calls) controller.enqueue(call);
            }
          }
          controller.enqueue(part);
        },
      }),
    );
    return { ...result, stream };
  },
});

const IGNORED_CALL = {
  ok: false,
  code: 'ignored',
  message: 'A surface was already accepted in this response; this call was not run.',
} as const;

function abortReason(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason : new Error('The run was aborted');
}

function toRunError(error: unknown): Error {
  if (error instanceof AgentRunError) return error;
  return new AgentRunError('provider_error', 'The model provider returned an error', {
    cause: new ProviderFailure(error),
  });
}

const leaveErrorToStream = (): void => undefined;

function warningCodes(warnings: readonly { readonly type: string }[]): ModelWarningCode[] {
  const codes = warnings.map(
    ({ type }) => MODEL_WARNING_CODES.find((code) => code === type) ?? 'unknown',
  );
  return [...new Set(codes)];
}

const sumOutput = (steps: readonly { usage: { outputTokens: number | undefined } }[]): number =>
  steps.reduce((total, step) => total + (step.usage.outputTokens ?? 0), 0);

const inputBudgetSpent = (
  steps: readonly { usage: { inputTokens: number | undefined } }[],
  maxInputTokens: number,
): boolean =>
  nextRequestPassesBudget(
    steps.reduce((total, step) => total + (step.usage.inputTokens ?? 0), 0),
    steps.at(-1)?.usage.inputTokens ?? 0,
    maxInputTokens,
  );

export function createSdkRunner(options: SdkRunnerOptions): AgentRunner {
  // Each call hands its warnings to `onWarning`; whatever else the SDK warns about stays silent.
  globalThis.AI_SDK_LOG_WARNINGS = false;
  return {
    model: options.name,
    createSession: (input) =>
      new SdkSession(input, {
        ...options,
        model: wrapLanguageModel({
          model: options.model,
          middleware: holdCallsUntilFinish((usage) => input.hooks.onStep(usage)),
        }),
      }),
  };
}

class SdkSession implements AgentSession {
  private messages: ModelMessage[];
  private phase: AgentPhase | undefined;
  private readonly toolbox: Toolbox;

  constructor(
    private readonly input: AgentSessionInput,
    private readonly options: SdkRunnerOptions,
  ) {
    this.messages = [
      {
        role: 'user',
        content: buildCaseMessage(input.caseSummary, input.userMessage, input.dataBlocks),
      },
    ];
    this.toolbox = createToolbox({ ports: input.ports, hooks: input.hooks, signal: input.signal });
  }

  async runPhase(request: PhaseRequest): Promise<PhaseOutcome> {
    const { signal, hooks } = this.input;
    signal.throwIfAborted();
    if (request.phase !== this.phase) {
      this.messages = pruneMessages({ messages: this.messages, reasoning: 'all' });
      this.phase = request.phase;
    }
    this.messages.push({
      role: 'user',
      content: buildPhaseMessage(request.phase, {
        priorDatasets: this.input.priorDatasets,
        ...(request.repairIssues ? { repairIssues: request.repairIssues } : {}),
      }),
    });

    const progress = { accepted: false };
    const tools = this.buildTools(request, progress);
    const surfaceAccepted: StopCondition<ToolSet> = () => progress.accepted;
    const tokenBudgetSpent: StopCondition<ToolSet> = ({ steps }) =>
      sumOutput(steps) >= request.limits.maxOutputTokens ||
      inputBudgetSpent(steps, request.limits.maxInputTokens);

    const result = streamText({
      model: this.options.model,
      instructions: buildSystemPrompt(),
      messages: [...this.messages],
      tools,
      ...(request.tools.length > 0
        ? {
            prepareStep: () => ({
              activeTools: [...request.tools],
              toolChoice: 'auto' as const,
            }),
          }
        : {}),
      stopWhen: [isStepCount(request.limits.maxSteps), surfaceAccepted, tokenBudgetSpent],
      maxOutputTokens: request.limits.maxOutputTokens,
      abortSignal: signal,
      maxRetries: this.options.maxRetries ?? DEFAULT_RETRIES,
      onError: leaveErrorToStream,
      onWarning: ({ warnings }) => {
        if (warnings.length > 0) hooks.onModelWarnings?.(warningCodes(warnings));
      },
      onStepEnd: async (step) => {
        if (step.text.trim().length > 0) await hooks.onText(step.text);
      },
    });

    try {
      for await (const part of result.stream) {
        if (part.type === 'error') throw part.error;
      }
      const steps = await result.steps;
      signal.throwIfAborted();
      this.messages.push(...(await result.responseMessages));

      if (progress.accepted) return { stop: 'done' };
      const last = steps.at(-1);
      if (last?.finishReason === 'length') {
        return { stop: request.phase === 'composing' ? 'cut_off' : 'token_limit' };
      }
      if (last?.finishReason === 'tool-calls') {
        return { stop: (await tokenBudgetSpent({ steps })) ? 'token_limit' : 'step_limit' };
      }
      return { stop: 'done' };
    } catch (error) {
      if (signal.aborted) throw abortReason(signal);
      throw toRunError(error);
    }
  }

  private buildTools(request: PhaseRequest, progress: { accepted: boolean }): ToolSet {
    let surfaceTurn: Promise<unknown> = Promise.resolve();
    const entries = request.tools.map((name: ToolName) => {
      const definition = TOOL_DEFINITIONS[name];
      const inputSchema = jsonSchema(
        z.toJSONSchema(definition.schema, { io: 'input', target: 'draft-7' }) as JSONSchema7,
      );
      const isUiTool = UI_TOOLS.some((candidate) => candidate === name);
      const run = async (args: unknown, toolCallId: string): Promise<unknown> => {
        const output = await this.toolbox.execute({ toolCallId, tool: name, args }, request.tools);
        const view = modelView(output);
        return output.ok && !isUiTool ? wrapToolData(name, view) : view;
      };
      const runSurface = async (args: unknown, toolCallId: string): Promise<unknown> => {
        if (progress.accepted) return IGNORED_CALL;
        const output = await this.toolbox.execute({ toolCallId, tool: name, args }, request.tools);
        if (output.ok) progress.accepted = true;
        return modelView(output);
      };
      return [
        name,
        tool({
          description: definition.description,
          inputSchema,
          execute: (args: unknown, { toolCallId }) => {
            if (!isUiTool) return run(args, toolCallId);
            const turn = surfaceTurn.then(() => runSurface(args, toolCallId));
            surfaceTurn = turn.catch(() => undefined);
            return turn;
          },
        }),
      ] as const;
    });
    return Object.fromEntries(entries);
  }
}
