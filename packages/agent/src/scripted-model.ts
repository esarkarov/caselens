import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';

export interface ScriptedStep {
  readonly text?: string;
  readonly calls?: readonly { readonly name: string; readonly input: unknown }[];
  readonly finish?: 'stop' | 'tool-calls' | 'length';
  readonly outputTokens?: number;
  readonly inputTokens?: number;
  /** Parts of the totals above, as a provider reports them. */
  readonly details?: UsageDetails;
  /** Texts the provider package warns with. */
  readonly warnings?: readonly string[];
}

export interface UsageDetails {
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly reasoningTokens?: number;
}

export function usageOf(inputTokens = 100, outputTokens = 20, details: UsageDetails = {}) {
  const cacheRead = details.cacheReadTokens;
  const cacheWrite = details.cacheWriteTokens;
  const reasoning = details.reasoningTokens;
  return {
    inputTokens: {
      total: inputTokens,
      noCache: inputTokens - (cacheRead ?? 0) - (cacheWrite ?? 0),
      cacheRead,
      cacheWrite,
    },
    outputTokens: {
      total: outputTokens,
      text: outputTokens - (reasoning ?? 0),
      reasoning,
    },
  };
}

function chunksOf(step: ScriptedStep, offset: number) {
  const calls = step.calls ?? [];
  return [
    ...(step.warnings === undefined
      ? []
      : [
          {
            type: 'stream-start' as const,
            warnings: step.warnings.map((message) => ({ type: 'other' as const, message })),
          },
        ]),
    ...(step.text === undefined
      ? []
      : [
          { type: 'text-start' as const, id: `t${String(offset)}` },
          { type: 'text-delta' as const, id: `t${String(offset)}`, delta: step.text },
          { type: 'text-end' as const, id: `t${String(offset)}` },
        ]),
    ...calls.map((call, index) => ({
      type: 'tool-call' as const,
      toolCallId: `call_${String(offset)}_${String(index)}`,
      toolName: call.name,
      input: JSON.stringify(call.input),
    })),
    {
      type: 'finish' as const,
      finishReason: {
        unified: step.finish ?? (calls.length > 0 ? ('tool-calls' as const) : ('stop' as const)),
        raw: undefined,
      },
      usage: usageOf(step.inputTokens, step.outputTokens, step.details),
    },
  ];
}

export type ScriptEntry = ScriptedStep | ((prompt: string) => ScriptedStep);

export function scriptedModel(steps: readonly ScriptEntry[]) {
  let index = 0;
  return new MockLanguageModelV4({
    doStream: (options) => {
      const entry = steps[index] ?? { text: 'Done.' };
      index += 1;
      const step = typeof entry === 'function' ? entry(JSON.stringify(options.prompt)) : entry;
      return Promise.resolve({ stream: simulateReadableStream({ chunks: chunksOf(step, index) }) });
    },
  });
}

export function hangingModel() {
  return new MockLanguageModelV4({
    doStream: (options) =>
      new Promise((_resolve, reject) => {
        const abort = () => {
          const reason: unknown = options.abortSignal?.reason;
          reject(reason instanceof Error ? reason : new Error('aborted'));
        };
        if (options.abortSignal?.aborted) abort();
        options.abortSignal?.addEventListener('abort', abort, { once: true });
      }),
  });
}

export function failingModel(message: string) {
  return new MockLanguageModelV4({ doStream: () => Promise.reject(new Error(message)) });
}
