import {
  generateText,
  hasToolCall,
  isStepCount,
  simulateReadableStream,
  streamText,
  tool,
} from 'ai';
import { MockLanguageModelV4, mockValues } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

const readCase = tool({
  description: 'Read a support case (read-only).',
  inputSchema: z.object({ caseId: z.string() }),
  execute: ({ caseId }) => Promise.resolve({ caseId, status: 'open' as const }),
});

const proposeSurface = tool({
  description: 'Finish the run by proposing a surface built from the catalog.',
  inputSchema: z.object({ title: z.string() }),
  execute: ({ title }) => Promise.resolve({ accepted: true, title }),
});

function toolCallStep(toolCallId: string, toolName: string, input: unknown) {
  return {
    content: [{ type: 'tool-call' as const, toolCallId, toolName, input: JSON.stringify(input) }],
    finishReason: { unified: 'tool-calls' as const, raw: undefined },
    usage,
    warnings: [],
  };
}

describe('AI SDK feasibility (Spike B)', () => {
  it('runs a multi-step tool loop with per-step tool selection, stop conditions and usage', async () => {
    const nextStep = mockValues(
      toolCallStep('call-1', 'readCase', { caseId: 'CASE-1' }),
      toolCallStep('call-2', 'proposeSurface', { title: 'Refund approved' }),
      toolCallStep('call-3', 'readCase', { caseId: 'never-reached' }),
    );
    const model = new MockLanguageModelV4({ doGenerate: () => Promise.resolve(nextStep()) });

    const result = await generateText({
      model,
      tools: { readCase, proposeSurface },
      stopWhen: [isStepCount(5), hasToolCall('proposeSurface')],
      prepareStep: ({ stepNumber }) =>
        stepNumber === 0
          ? { activeTools: ['readCase'], toolChoice: 'required' }
          : {
              activeTools: ['proposeSurface'],
              toolChoice: { type: 'tool', toolName: 'proposeSurface' },
            },
      prompt: 'Investigate CASE-1',
    });

    expect(result.steps).toHaveLength(2);
    expect(result.steps[0]?.toolResults[0]?.output).toEqual({ caseId: 'CASE-1', status: 'open' });
    expect(result.steps[1]?.toolCalls[0]?.toolName).toBe('proposeSurface');
    expect(model.doGenerateCalls.map((call) => call.tools?.map((t) => t.name))).toEqual([
      ['readCase'],
      ['proposeSurface'],
    ]);
    expect(model.doGenerateCalls.map((call) => call.toolChoice)).toEqual([
      { type: 'required' },
      { type: 'tool', toolName: 'proposeSurface' },
    ]);
    expect(result.usage.inputTokens).toBe(20);
    expect(result.usage.outputTokens).toBe(10);
  });

  it('streams text deltas and tool events through the stream property', async () => {
    const model = new MockLanguageModelV4({
      doStream: () =>
        Promise.resolve({
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start', id: 't1' },
              { type: 'text-delta', id: 't1', delta: 'Looking up ' },
              { type: 'text-delta', id: 't1', delta: 'the case.' },
              { type: 'text-end', id: 't1' },
              {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'readCase',
                input: JSON.stringify({ caseId: 'CASE-1' }),
              },
              { type: 'finish', finishReason: { unified: 'tool-calls', raw: undefined }, usage },
            ],
          }),
        }),
    });

    const result = streamText({ model, tools: { readCase }, prompt: 'Investigate CASE-1' });
    const types: string[] = [];
    for await (const part of result.stream) {
      types.push(part.type);
    }

    expect(types).toEqual(
      expect.arrayContaining(['text-delta', 'tool-call', 'tool-result', 'finish']),
    );
    expect(await result.text).toBe('Looking up the case.');
    expect((await result.usage).inputTokens).toBe(10);
  });

  it('forwards the caller abort signal to the model', async () => {
    const controller = new AbortController();
    const model = new MockLanguageModelV4({
      doGenerate: (options) => {
        controller.abort(new Error('user cancelled'));
        if (options.abortSignal?.aborted) {
          return Promise.reject(options.abortSignal.reason as Error);
        }
        return Promise.resolve(toolCallStep('x', 'readCase', { caseId: 'CASE-1' }));
      },
    });

    await expect(
      generateText({
        model,
        prompt: 'Investigate',
        abortSignal: controller.signal,
        maxRetries: 0,
      }),
    ).rejects.toThrow('user cancelled');
  });
});
