import { createHash, randomUUID } from 'node:crypto';

import { PHASE_TOOLS } from '@caselens/contracts';
import { APICallError, simulateReadableStream, streamText, tool } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { EXAMPLE_SURFACE } from './prompts';
import { AgentRunError } from './runner';
import { usageOf } from './scripted-model';
import { createSdkRunner } from './sdk-runner';
import { SUMMARY, createRecordedHooks, createRecordedPorts } from './test-ports';

type CallOptions = Parameters<MockLanguageModelV4['doStream']>[0];
type PromptMessage = CallOptions['prompt'][number];

interface Reply {
  readonly text?: string;
  readonly calls?: readonly { readonly name: string; readonly input: unknown }[];
}

const LIMITS = { maxSteps: 10, maxInputTokens: 200_000, maxOutputTokens: 10_000 };

const digest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

const bindingOf = (options: CallOptions, prefix: readonly PromptMessage[]): string =>
  digest({
    system: options.prompt.filter((message) => message.role === 'system'),
    tools: options.tools ?? null,
    prefix: prefix.filter((message) => message.role !== 'system'),
  });

const reasoningParts = (message: PromptMessage) =>
  message.role === 'assistant' ? message.content.filter((part) => part.type === 'reasoning') : [];

const signatureOf = (part: { providerOptions?: unknown }): unknown =>
  (part.providerOptions as { anthropic?: { signature?: unknown } } | undefined)?.anthropic
    ?.signature;

const rejected = (message: string) =>
  Promise.reject(
    new APICallError({
      message,
      url: 'https://provider.test/v1/messages',
      requestBodyValues: {},
      statusCode: 400,
      isRetryable: false,
    }),
  );

/** The request rules of a model that always thinks: no forced tool, no sampling, no prefill. */
function ruleBroken(options: CallOptions): string | undefined {
  const choice = options.toolChoice?.type;
  if (choice === 'required' || choice === 'tool') return `tool_choice: type "${choice}"`;
  const thinking = (
    options.providerOptions?.anthropic as { thinking?: { type?: unknown } } | undefined
  )?.thinking;
  if (thinking?.type === 'disabled' || options.reasoning === 'none') return 'thinking disabled';
  for (const key of ['temperature', 'topP', 'topK'] as const) {
    if (options[key] !== undefined) return `${key} is not supported`;
  }
  if (options.prompt.at(-1)?.role === 'assistant') return 'prefilled assistant turn';
  return undefined;
}

/**
 * Plays the provider's rules for a model that always thinks. A signed reasoning block is accepted
 * only when `system`, `tools` and every earlier message are what they were when the block was
 * made, and `ruleBroken` answers `400`. Each reply carries a signed block, an empty signed block
 * and a redacted block.
 */
function signingModel(replies: readonly Reply[]) {
  let index = 0;
  const redacted = new Map<string, string>();
  return new MockLanguageModelV4({
    doStream: (options) => {
      const broken = ruleBroken(options);
      if (broken !== undefined) return rejected(broken);
      const replayValid = options.prompt.every((message, at) =>
        reasoningParts(message).every((part) => {
          const binding = bindingOf(options, options.prompt.slice(0, at));
          const signature = signatureOf(part);
          const data = (part.providerOptions as { anthropic?: { redactedData?: unknown } })
            .anthropic?.redactedData;
          return typeof signature === 'string'
            ? signature === binding
            : typeof data === 'string' && redacted.get(data) === binding;
        }),
      );
      if (!replayValid) return rejected('Invalid signature in thinking block.');
      const reply = replies[index] ?? { text: 'Done.' };
      index += 1;
      const binding = bindingOf(options, options.prompt);
      const sealed = `r${String(index)}`;
      redacted.set(sealed, binding);
      const thought = (id: string, text: string, metadata: Record<string, string>) => [
        { type: 'reasoning-start' as const, id },
        { type: 'reasoning-delta' as const, id, delta: text },
        {
          type: 'reasoning-delta' as const,
          id,
          delta: '',
          providerMetadata: { anthropic: metadata },
        },
        { type: 'reasoning-end' as const, id },
      ];
      const calls = reply.calls ?? [];
      return Promise.resolve({
        stream: simulateReadableStream({
          chunks: [
            ...thought(`a${String(index)}`, 'Thinking it over.', { signature: binding }),
            ...thought(`b${String(index)}`, '', { signature: binding }),
            {
              type: 'reasoning-start' as const,
              id: `c${String(index)}`,
              providerMetadata: { anthropic: { redactedData: sealed } },
            },
            { type: 'reasoning-end' as const, id: `c${String(index)}` },
            ...(reply.text === undefined
              ? []
              : [
                  { type: 'text-start' as const, id: `t${String(index)}` },
                  { type: 'text-delta' as const, id: `t${String(index)}`, delta: reply.text },
                  { type: 'text-end' as const, id: `t${String(index)}` },
                ]),
            ...calls.map((call, at) => ({
              type: 'tool-call' as const,
              toolCallId: `call_${String(index)}_${String(at)}`,
              toolName: call.name,
              input: JSON.stringify(call.input),
            })),
            {
              type: 'finish' as const,
              finishReason: {
                unified: calls.length > 0 ? ('tool-calls' as const) : ('stop' as const),
                raw: undefined,
              },
              usage: usageOf(),
            },
          ],
        }),
      });
    },
  });
}

function startSession(model: MockLanguageModelV4) {
  const recorded = createRecordedPorts();
  const hooks = createRecordedHooks();
  const session = createSdkRunner({ model, name: 'mock:signing', maxRetries: 0 }).createSession({
    caseSummary: SUMMARY,
    userMessage: 'Why is order 8f3a21 late?',
    priorDatasets: [],
    ports: recorded.ports,
    hooks,
    signal: new AbortController().signal,
  });
  return { session, recorded, hooks };
}

const withoutReasoning = (prompt: readonly PromptMessage[]) =>
  prompt.map((message) =>
    message.role === 'assistant'
      ? { ...message, content: message.content.filter((part) => part.type !== 'reasoning') }
      : message,
  );

const GATHER: Reply[] = [
  {
    calls: [
      { name: 'getCase', input: {} },
      { name: 'getOrder', input: {} },
    ],
  },
  { calls: [{ name: 'getShipmentEvents', input: {} }] },
  { text: 'I have what I need.' },
];

describe('thinking replay', () => {
  it('runs gathering, analyzing and one repair against a model that checks replayed thinking', async () => {
    const model = signingModel([
      ...GATHER,
      { text: 'The order was ten days late.' },
      { text: 'Here is my answer in words.' },
      { calls: [{ name: 'publishSurface', input: { surface: EXAMPLE_SURFACE } }] },
    ]);
    const { session, recorded } = startSession(model);

    for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
      expect(await session.runPhase({ phase, tools: PHASE_TOOLS[phase], limits: LIMITS })).toEqual({
        stop: 'done',
      });
    }
    expect(recorded.published).toEqual([]);
    expect(
      await session.runPhase({
        phase: 'composing',
        tools: PHASE_TOOLS.composing,
        limits: LIMITS,
        repairIssues: [{ code: 'no_surface', path: '', message: 'Publish a surface.' }],
      }),
    ).toEqual({ stop: 'done' });

    expect(recorded.published).toEqual([EXAMPLE_SURFACE]);
    expect(model.doStreamCalls).toHaveLength(6);
  });

  it('replays thinking unchanged between the requests of one phase', async () => {
    const model = signingModel(GATHER);
    const { session } = startSession(model);

    await session.runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS });

    const [, second, third] = model.doStreamCalls;
    const replayed = (call: CallOptions | undefined) =>
      (call?.prompt ?? []).flatMap((message) => reasoningParts(message));
    expect(replayed(second)).toHaveLength(3);
    expect(replayed(third)).toHaveLength(6);
    expect(replayed(third).slice(0, 3)).toEqual(replayed(second));
    expect(replayed(second).map(signatureOf).filter(Boolean)).toHaveLength(2);
  });

  it('sends the thinking of a composing attempt back unchanged in its repair', async () => {
    const model = signingModel([
      ...GATHER,
      { text: 'The order was ten days late.' },
      { text: 'Here is my answer in words.' },
      { calls: [{ name: 'publishSurface', input: { surface: EXAMPLE_SURFACE } }] },
    ]);
    const { session, recorded } = startSession(model);
    for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
      await session.runPhase({ phase, tools: PHASE_TOOLS[phase], limits: LIMITS });
    }
    await session.runPhase({
      phase: 'composing',
      tools: PHASE_TOOLS.composing,
      limits: LIMITS,
      repairIssues: [{ code: 'no_surface', path: '', message: 'Publish a surface.' }],
    });

    const [attempt, repair] = model.doStreamCalls.slice(4);
    const sent = attempt?.prompt ?? [];
    const resent = repair?.prompt ?? [];
    expect(resent.slice(0, sent.length)).toEqual(sent);
    expect(repair?.tools).toEqual(attempt?.tools);
    const answer = resent[sent.length];
    expect(answer?.role).toBe('assistant');
    const thinking = answer ? reasoningParts(answer) : [];
    const signed = attempt ? bindingOf(attempt, sent) : '';
    expect(thinking.map((part) => [part.text, signatureOf(part)])).toEqual([
      ['Thinking it over.', signed],
      ['', signed],
      ['', undefined],
    ]);
    expect(recorded.published).toEqual([EXAMPLE_SURFACE]);
  });

  it('is refused by the strict model when a request forces a tool, turns thinking off or samples', async () => {
    const errorOf = async (
      settings: Pick<
        Parameters<typeof streamText>[0],
        'tools' | 'toolChoice' | 'temperature' | 'providerOptions'
      >,
    ) => {
      const result = streamText({
        ...settings,
        prompt: 'Hello',
        model: signingModel([]),
        maxRetries: 0,
        onError: () => undefined,
      });
      for await (const part of result.stream) if (part.type === 'error') return part.error;
      return undefined;
    };

    const outcomes = [
      await errorOf({
        tools: { getCase: tool({ inputSchema: z.object({}) }) },
        toolChoice: 'required',
      }),
      await errorOf({ temperature: 0.2 }),
      await errorOf({
        providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
      }),
      await errorOf({}),
    ];

    expect(outcomes.map((outcome) => APICallError.isInstance(outcome))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('hands analyzing every earlier text, tool call and tool result, and no reasoning', async () => {
    const model = signingModel([...GATHER, { text: 'Analysis.' }]);
    const { session } = startSession(model);

    await session.runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS });
    const gathered = model.doStreamCalls[2]?.prompt ?? [];
    await session.runPhase({ phase: 'analyzing', tools: PHASE_TOOLS.analyzing, limits: LIMITS });

    const analyzing = model.doStreamCalls[3];
    const prompt = analyzing?.prompt ?? [];
    expect(analyzing?.tools).toBeUndefined();
    expect(prompt.flatMap(reasoningParts)).toEqual([]);
    const lastAnswer = prompt.at(-2);
    expect(prompt.slice(0, gathered.length)).toEqual(withoutReasoning(gathered));
    expect(lastAnswer).toMatchObject({
      role: 'assistant',
      content: [{ type: 'text', text: 'I have what I need.' }],
    });
    const parts = prompt.flatMap((message): readonly { readonly type: string }[] =>
      message.role === 'assistant' || message.role === 'tool' ? message.content : [],
    );
    expect(parts.filter((part) => part.type === 'tool-call')).toHaveLength(3);
    expect(parts.filter((part) => part.type === 'tool-result')).toHaveLength(3);
  });
});

describe('provider failures', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the status, type and request id and prints nothing of the message or bodies', async () => {
    const planted = `planted-${randomUUID()} the customer wrote this`;
    const requestId = `req_${randomUUID().replaceAll('-', '')}`;
    const said = `tool_choice: type "any" is not supported. ${planted}`;
    const failure = new APICallError({
      message: `messages.3.content.0: ${planted}`,
      url: 'https://provider.test/v1/messages',
      requestBodyValues: { messages: [{ role: 'user', content: planted }] },
      statusCode: 400,
      responseHeaders: { 'request-id': requestId },
      responseBody: JSON.stringify({
        type: 'error',
        error: { type: 'invalid_request_error', message: said },
      }),
      data: { type: 'error', error: { type: 'invalid_request_error', message: said } },
      isRetryable: false,
    });
    const printed: string[] = [];
    const record = (...args: unknown[]) => {
      printed.push(args.map((arg) => (arg instanceof Error ? arg.stack : String(arg))).join(' '));
    };
    for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
      vi.spyOn(console, method).mockImplementation(record);
    }
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
        record(chunk);
        return true;
      });
    }
    const model = new MockLanguageModelV4({ doStream: () => Promise.reject(failure) });
    const { session } = startSession(model);

    const error = await session
      .runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS })
      .catch((caught: unknown) => caught);
    vi.restoreAllMocks();

    expect(error).toBeInstanceOf(AgentRunError);
    const { cause } = error as AgentRunError;
    expect(cause).toMatchObject({
      name: 'ProviderFailure',
      providerStatus: 400,
      providerErrorType: 'invalid_request_error',
      providerRequestId: requestId,
      providerReason: 'tool_choice',
    });
    expect((cause as Error).cause).toBeUndefined();
    const kept = JSON.stringify({ error, cause, own: Object.entries(cause as object) });
    expect(kept).not.toContain('planted-');
    expect(kept).not.toContain('not supported');
    expect(String((cause as Error).stack)).not.toContain('planted-');
    expect(printed.join('\n')).not.toContain('planted-');
  });

  it('keeps only identifiers of a provider error type and request id', async () => {
    const failure = new APICallError({
      message: 'failed',
      url: 'https://provider.test/v1/messages',
      requestBodyValues: {},
      statusCode: 529,
      responseHeaders: { 'request-id': 'id with spaces' },
      data: { type: 'error', error: { type: 'Overloaded: try again', message: 'busy' } },
    });
    const model = new MockLanguageModelV4({ doStream: () => Promise.reject(failure) });
    const { session } = startSession(model);

    const error = await session
      .runPhase({ phase: 'analyzing', tools: PHASE_TOOLS.analyzing, limits: LIMITS })
      .catch((caught: unknown) => caught);

    const cause = (error as AgentRunError).cause;
    expect(cause).toMatchObject({ providerStatus: 529 });
    expect(cause).toMatchObject({ providerErrorType: undefined, providerRequestId: undefined });
  });
});
