import type { AgentSessionInput } from '@caselens/agent';
import { describe, expect, it } from 'vitest';

import { loadConfig } from './platform/config';
import { createLogger } from './platform/logging';
import { MODEL_OFF_RUNNER, createRunner, logRunCostPolicy, runCostPolicy } from './runtime';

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
    runner.createSession(probe(externalRef, signal)).runPhase({
      phase: 'gathering',
      tools: [],
      limits: { maxSteps: 0, maxInputTokens: 0, maxOutputTokens: 0 },
    });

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

describe('runCostPolicy', () => {
  const usage = { inputTokens: 53_111, outputTokens: 2_183 };
  const PRICES = {
    AGENT_PRICE_INPUT_MICROS_PER_MTOK: '2000000',
    AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: '10000000',
  };
  const SDK = { ...ENV, AGENT_RUNNER: 'sdk', AGENT_MODEL: 'm', AGENT_API_KEY: 'k' };

  it('prices the SDK runner from the configured prices', () => {
    const policy = runCostPolicy(loadConfig({ ...SDK, ...PRICES }).agent);
    expect(policy.costUnknown).toBe(false);
    expect(policy.modelCallsOff).toBe(false);
    expect(policy.estimateCost(usage)).toBe(128_052);
  });

  it('refuses runs of the SDK runner without prices instead of counting them as free', () => {
    const policy = runCostPolicy(loadConfig(SDK).agent);
    expect(policy.costUnknown).toBe(true);
    expect(policy.estimateCost(usage)).toBeNull();
  });

  it('counts the fake runner as free, with or without prices', () => {
    for (const env of [ENV, { ...ENV, ...PRICES }]) {
      const policy = runCostPolicy(loadConfig(env).agent);
      expect(policy.costUnknown).toBe(false);
      expect(policy.estimateCost(usage)).toBe(0);
    }
    expect(runCostPolicy(loadConfig(SDK).agent, 'fake').costUnknown).toBe(false);
  });

  it('carries the kill switch, which a missing price never blocks', () => {
    const agent = loadConfig({ ...ENV, AGENT_RUNNER: 'sdk', AGENT_KILL_SWITCH: 'on' }).agent;
    expect(runCostPolicy(agent)).toMatchObject({ modelCallsOff: true, costUnknown: true });
  });
});

describe('createRunner with the kill switch on', () => {
  it('starts without a model or key and builds no provider model', () => {
    const agent = loadConfig({ ...ENV, AGENT_RUNNER: 'sdk', AGENT_KILL_SWITCH: 'on' }).agent;
    const runner = createRunner(agent);
    expect(runner).toBe(MODEL_OFF_RUNNER);
    expect(() => runner.createSession(probe('HG-1001', new AbortController().signal))).toThrow(
      /Model calls are off/,
    );
  });

  it('ignores a configured key while it is on', () => {
    const agent = loadConfig({
      ...ENV,
      AGENT_RUNNER: 'sdk',
      AGENT_MODEL: 'm',
      AGENT_API_KEY: 'k',
      AGENT_KILL_SWITCH: 'on',
    }).agent;
    expect(createRunner(agent)).toBe(MODEL_OFF_RUNNER);
  });
});

describe('logRunCostPolicy', () => {
  const linesFor = (env: Record<string, string>) => {
    const lines: { level: number; msg: string }[] = [];
    const logger = createLogger(
      { log: { level: 'info' } },
      {
        write: (line: string) => {
          lines.push(JSON.parse(line) as { level: number; msg: string });
        },
      },
    );
    logRunCostPolicy(logger, runCostPolicy(loadConfig({ ...ENV, ...env }).agent));
    return lines.map(({ level, msg }) => ({ level, msg }));
  };

  it('names the kill switch at start', () => {
    expect(linesFor({ AGENT_RUNNER: 'sdk', AGENT_KILL_SWITCH: 'on' })).toEqual([
      {
        level: 40,
        msg: expect.stringMatching(/^kill switch on \(AGENT_KILL_SWITCH=on\)/) as unknown,
      },
    ]);
  });

  it('names the missing prices of the SDK runner at start, and nothing else', () => {
    expect(linesFor({ AGENT_RUNNER: 'sdk', AGENT_MODEL: 'm', AGENT_API_KEY: 'k' })).toEqual([
      {
        level: 40,
        msg: expect.stringMatching(/^run starts refused: .*AGENT_PRICE_INPUT/) as unknown,
      },
    ]);
    expect(linesFor({})).toEqual([]);
    expect(
      linesFor({
        AGENT_RUNNER: 'sdk',
        AGENT_MODEL: 'm',
        AGENT_API_KEY: 'k',
        AGENT_PRICE_INPUT_MICROS_PER_MTOK: '1',
        AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: '1',
      }),
    ).toEqual([]);
  });
});
