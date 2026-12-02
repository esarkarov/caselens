import type { AgentSessionInput } from '@caselens/agent';
import { describe, expect, it } from 'vitest';

import { loadConfig } from './platform/config';
import { createRunner } from './runtime';

const ENV = {
  DATABASE_URL: 'postgres://app:app-password-123@127.0.0.1:5432/caselens',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  APP_BASE_URL: 'http://127.0.0.1:3000',
};

function probe(externalRef: string, signal: AbortSignal): AgentSessionInput {
  return {
    caseSummary: { externalRef, type: 'late_delivery', orderRef: null },
    userMessage: 'why?',
    priorDatasets: [],
    ports: {},
    hooks: { onStep: () => Promise.resolve() },
    signal,
  } as unknown as AgentSessionInput;
}

describe('createRunner with fake settings', () => {
  const runner = createRunner(loadConfig({ ...ENV, AGENT_FAKE_SCENARIOS: 'HG-1003=stall' }).agent);
  const analyze = (externalRef: string, signal: AbortSignal) =>
    runner
      .createSession(probe(externalRef, signal))
      .runPhase({ phase: 'gathering', tools: [], limits: { maxSteps: 0, maxOutputTokens: 0 } });

  it('gives a listed case its scenario and every other case the happy path', async () => {
    const controller = new AbortController();
    const stalled = analyze('HG-1003', controller.signal);
    controller.abort(new Error('stop'));

    await expect(stalled).rejects.toThrow('stop');
    await expect(analyze('HG-1001', new AbortController().signal)).resolves.toEqual({
      stop: 'step_limit',
    });
  });
});
