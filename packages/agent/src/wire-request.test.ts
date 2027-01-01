import { randomUUID } from 'node:crypto';

import { createAnthropic } from '@ai-sdk/anthropic';
import { PHASE_TOOLS, type AgentPhase, type SurfaceIssue } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { EXAMPLE_SURFACE } from './prompts';
import type { PhaseOutcome } from './runner';
import { createSdkRunner } from './sdk-runner';
import { SUMMARY, createRecordedHooks, createRecordedPorts } from './test-ports';

type Block =
  | { readonly type: 'thinking'; readonly thinking: string; readonly signature: string }
  | { readonly type: 'text'; readonly text: string }
  | {
      readonly type: 'tool_use';
      readonly name: string;
      readonly input: unknown;
      readonly cut?: true;
    };

interface Reply {
  readonly blocks: readonly Block[];
  readonly stop: 'end_turn' | 'tool_use' | 'max_tokens';
}

interface WireBlock {
  readonly type: string;
  readonly id?: string;
  readonly tool_use_id?: string;
  readonly signature?: string;
  readonly thinking?: string;
}

interface WireMessage {
  readonly role: string;
  readonly content: string | readonly WireBlock[];
}

interface WireBody {
  readonly max_tokens: number;
  readonly system?: unknown;
  readonly tools?: readonly { readonly input_schema: { readonly type?: unknown } }[];
  readonly tool_choice?: { readonly type: string };
  readonly thinking?: { readonly type: string };
  readonly messages: readonly WireMessage[];
  readonly [key: string]: unknown;
}

const sse = (event: Record<string, unknown>): string =>
  `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`;

function blockEvents(block: Block, at: number, reply: number): Record<string, unknown>[] {
  if (block.type === 'thinking') {
    return [
      {
        type: 'content_block_start',
        index: at,
        content_block: { type: 'thinking', thinking: '', signature: '' },
      },
      {
        type: 'content_block_delta',
        index: at,
        delta: { type: 'thinking_delta', thinking: block.thinking },
      },
      {
        type: 'content_block_delta',
        index: at,
        delta: { type: 'signature_delta', signature: block.signature },
      },
    ];
  }
  if (block.type === 'text') {
    return [
      { type: 'content_block_start', index: at, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: at, delta: { type: 'text_delta', text: block.text } },
    ];
  }
  const json = JSON.stringify(block.input);
  return [
    {
      type: 'content_block_start',
      index: at,
      content_block: {
        type: 'tool_use',
        id: `toolu_${String(reply)}_${String(at)}`,
        name: block.name,
        input: {},
      },
    },
    {
      type: 'content_block_delta',
      index: at,
      delta: {
        type: 'input_json_delta',
        partial_json: block.cut ? json.slice(0, Math.floor(json.length / 2)) : json,
      },
    },
  ];
}

function streamOf(reply: Reply, index: number): string {
  const events: Record<string, unknown>[] = [
    {
      type: 'message_start',
      message: {
        id: `msg_${String(index)}`,
        type: 'message',
        role: 'assistant',
        model: 'claude-test',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1 },
      },
    },
  ];
  reply.blocks.forEach((block, at) => {
    events.push(...blockEvents(block, at, index), { type: 'content_block_stop', index: at });
  });
  events.push(
    {
      type: 'message_delta',
      delta: { stop_reason: reply.stop, stop_sequence: null },
      usage: { output_tokens: 40 },
    },
    { type: 'message_stop' },
  );
  return events.map(sse).join('');
}

/** The installed Anthropic provider, answering from a script through a local `fetch`. */
function wire(modelId: string, replies: readonly Reply[]) {
  const bodies: WireBody[] = [];
  const fetch = (_url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    bodies.push(JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as WireBody);
    const reply = replies[bodies.length - 1] ?? {
      blocks: [{ type: 'text', text: 'Done.' }],
      stop: 'end_turn',
    };
    return Promise.resolve(
      new Response(streamOf(reply, bodies.length), {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }),
    );
  };
  const provider = createAnthropic({ apiKey: `test-${randomUUID()}`, fetch });
  const recorded = createRecordedPorts();
  const session = createSdkRunner({
    model: provider(modelId),
    name: modelId,
    maxRetries: 0,
  }).createSession({
    caseSummary: SUMMARY,
    userMessage: 'Why is order 8f3a21 late?',
    priorDatasets: [],
    ports: recorded.ports,
    hooks: createRecordedHooks(),
    signal: new AbortController().signal,
  });
  const run = (phase: AgentPhase, repairIssues?: readonly SurfaceIssue[]): Promise<PhaseOutcome> =>
    session.runPhase({
      phase,
      tools: PHASE_TOOLS[phase],
      limits: LIMITS,
      ...(repairIssues ? { repairIssues } : {}),
    });
  return { bodies, recorded, run };
}

const LIMITS = { maxSteps: 10, maxInputTokens: 200_000, maxOutputTokens: 8_000 };
const NO_SURFACE: SurfaceIssue[] = [{ code: 'no_surface', path: '', message: 'Publish one.' }];

const thought = (n: number): Block => ({
  type: 'thinking',
  thinking: `Thinking ${String(n)}.`,
  signature: `sig-${String(n)}`,
});
const publish = (cut?: true): Block => ({
  type: 'tool_use',
  name: 'publishSurface',
  input: { surface: EXAMPLE_SURFACE },
  ...(cut ? { cut } : {}),
});

const BEFORE_COMPOSING: readonly Reply[] = [
  { blocks: [thought(1), { type: 'tool_use', name: 'getCase', input: {} }], stop: 'tool_use' },
  { blocks: [thought(2), { type: 'text', text: 'I have what I need.' }], stop: 'end_turn' },
  { blocks: [thought(3), { type: 'text', text: 'The order was late.' }], stop: 'end_turn' },
];

const blocksOf = (message: WireMessage | undefined): readonly WireBlock[] =>
  typeof message?.content === 'string' ? [] : (message?.content ?? []);

/** The request rules of a model that always thinks (Sonnet 5.6 migration guide). */
function expectAllowed(body: WireBody): void {
  expect(body.tool_choice?.type ?? 'auto').toBe('auto');
  expect(body.thinking?.type ?? 'adaptive').toBe('adaptive');
  for (const key of ['temperature', 'top_p', 'top_k']) expect(body).not.toHaveProperty(key);
  expect(body.max_tokens).toBeLessThanOrEqual(LIMITS.maxOutputTokens);
  expect(body.messages.at(-1)?.role).toBe('user');
  for (const definition of body.tools ?? []) expect(definition.input_schema.type).toBe('object');
  body.messages.forEach((message, at) => {
    if (message.role !== 'assistant') return;
    const answered = new Set(blocksOf(body.messages[at + 1]).map((block) => block.tool_use_id));
    for (const block of blocksOf(message)) {
      if (block.type === 'tool_use') expect(answered).toContain(block.id);
    }
  });
}

describe.each(['claude-sonnet-5-6', 'claude-sonnet-5', 'claude-opus-5-5'])(
  'request bodies the installed provider builds for %s',
  (modelId) => {
    it('keep every rule in each phase and in a repair', async () => {
      const { bodies, recorded, run } = wire(modelId, [
        ...BEFORE_COMPOSING,
        { blocks: [thought(4), { type: 'text', text: 'My answer in words.' }], stop: 'end_turn' },
        { blocks: [thought(5), publish()], stop: 'tool_use' },
      ]);

      for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
        expect(await run(phase)).toEqual({ stop: 'done' });
      }
      expect(await run('composing', NO_SURFACE)).toEqual({ stop: 'done' });

      expect(bodies).toHaveLength(5);
      for (const body of bodies) expectAllowed(body);
      expect(bodies.map((body) => body.tool_choice?.type)).toEqual([
        'auto',
        'auto',
        undefined,
        'auto',
        'auto',
      ]);
      expect(recorded.published).toEqual([EXAMPLE_SURFACE]);
    });

    it('sends the composing thinking back unchanged in the repair', async () => {
      const { bodies, run } = wire(modelId, [
        ...BEFORE_COMPOSING,
        { blocks: [thought(4), { type: 'text', text: 'My answer in words.' }], stop: 'end_turn' },
        { blocks: [thought(5), publish()], stop: 'tool_use' },
      ]);
      for (const phase of ['gathering', 'analyzing', 'composing'] as const) await run(phase);
      await run('composing', NO_SURFACE);

      const [attempt, repair] = bodies.slice(3);
      expect(repair?.system).toEqual(attempt?.system);
      expect(repair?.tools).toEqual(attempt?.tools);
      const sent = attempt?.messages ?? [];
      expect(repair?.messages.slice(0, sent.length)).toEqual(sent);
      const answer = repair?.messages[sent.length];
      expect(answer?.role).toBe('assistant');
      expect(blocksOf(answer).filter((block) => block.type === 'thinking')).toEqual([
        { type: 'thinking', thinking: 'Thinking 4.', signature: 'sig-4' },
      ]);
      expect(
        bodies.slice(2).flatMap((body) =>
          body.messages.flatMap((message) =>
            blocksOf(message)
              .filter((block) => block.type === 'thinking')
              .map((block) => block.signature),
          ),
        ),
      ).not.toContain('sig-1');
    });

    it('runs no call of a response cut off at max_tokens and sends a valid repair', async () => {
      const { bodies, recorded, run } = wire(modelId, [
        ...BEFORE_COMPOSING,
        { blocks: [thought(4), publish(true)], stop: 'max_tokens' },
        { blocks: [thought(5), publish()], stop: 'tool_use' },
      ]);
      for (const phase of ['gathering', 'analyzing'] as const) await run(phase);

      expect(await run('composing')).toEqual({ stop: 'cut_off' });
      expect(recorded.published).toEqual([]);
      expect(await run('composing', NO_SURFACE)).toEqual({ stop: 'done' });

      for (const body of bodies) expectAllowed(body);
      expect(recorded.published).toEqual([EXAMPLE_SURFACE]);
    });
  },
);
