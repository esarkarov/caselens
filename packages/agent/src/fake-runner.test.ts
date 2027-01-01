import { PHASE_TOOLS, type AgentPhase } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { createFakeRunner, type FakeScenario } from './fake-runner';
import { AgentRunError, type AgentSession } from './runner';
import { SUMMARY, createRecordedHooks, createRecordedPorts } from './test-ports';

const LIMITS = { maxSteps: 50, maxInputTokens: 200_000, maxOutputTokens: 100_000 };

function start(
  scenario: FakeScenario,
  signal: AbortSignal = new AbortController().signal,
  stepDelayMs = 0,
) {
  const recorded = createRecordedPorts();
  const hooks = createRecordedHooks();
  const session = createFakeRunner({ scenario, stepDelayMs }).createSession({
    caseSummary: SUMMARY,
    userMessage: 'Why is order 8f3a21 late?',
    priorDatasets: [],
    ports: recorded.ports,
    hooks,
    signal,
  });
  const phase = (name: AgentPhase, limits = LIMITS) =>
    session.runPhase({ phase: name, tools: PHASE_TOOLS[name], limits });
  return { recorded, hooks, session, phase };
}

async function runAll(session: AgentSession) {
  const limits = LIMITS;
  for (const phase of ['gathering', 'analyzing', 'composing'] as const) {
    await session.runPhase({ phase, tools: PHASE_TOOLS[phase], limits });
  }
}

describe('fake runner: happy path', () => {
  it('gathers with read tools, analyzes, and publishes a valid surface through the ports', async () => {
    const { session, hooks, recorded } = start('happy');

    await runAll(session);

    expect(hooks.started.map((event) => event.tool)).toEqual([
      'getCase',
      'getOrder',
      'getShipmentEvents',
      'getCustomerHistory',
      'searchPolicy',
      'publishSurface',
    ]);
    expect(hooks.finished.every((event) => event.ok)).toBe(true);
    expect(recorded.published).toHaveLength(1);
    expect(hooks.texts).toEqual([
      'Order ORD-8F3A21 was promised for 20 November 2026 and delivered on 30 November 2026, 10 calendar days late, across 2 carrier scans. Policy LD-1 may apply.',
      'The case view is ready. It shows the evidence for HG-1001.',
    ]);
    expect(hooks.steps.length).toBe(7);
  });

  it('refers to the order for the promise and the weekdays, and writes no count of its own', async () => {
    const { session, recorded } = start('happy');
    await runAll(session);

    const elements = (recorded.published[0] as { elements: Record<string, { props: object }> })
      .elements;
    const { orderDatasetId } = elements.shipments?.props as { orderDatasetId?: string };
    expect(orderDatasetId).toMatch(/^ds_/);
    expect(elements.weekdays).toEqual({
      id: 'weekdays',
      type: 'WeekdayCount',
      props: { orderDatasetId },
    });
  });

  it('is deterministic apart from generated ids', async () => {
    const first = start('happy');
    const second = start('happy');
    await runAll(first.session);
    await runAll(second.session);

    const names = (hooks: ReturnType<typeof createRecordedHooks>) =>
      hooks.finished.map((event) => [event.tool, event.ok, event.summary]);
    expect(names(first.hooks)).toEqual(names(second.hooks));
    expect(first.hooks.texts).toEqual(second.hooks.texts);
  });

  it('skips tools whose datasets already exist after a retry', async () => {
    const first = start('happy');
    await first.phase('gathering');
    const prior = first.hooks.finished.flatMap((event) =>
      event.datasetId === undefined ? [] : [event],
    );
    expect(prior.length).toBe(5);

    const recorded = createRecordedPorts();
    const hooks = createRecordedHooks();
    const result = await recorded.ports.datasets.store({
      toolName: 'getCase',
      columns: [],
      rows: [],
    });
    const session = createFakeRunner().createSession({
      caseSummary: SUMMARY,
      userMessage: 'again',
      priorDatasets: [{ tool: 'getCase', result }],
      ports: recorded.ports,
      hooks,
      signal: new AbortController().signal,
    });
    await session.runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS });

    expect(hooks.started.map((event) => event.tool)).not.toContain('getCase');
    expect(hooks.started).toHaveLength(4);
  });
});

describe('fake runner: scripted failures', () => {
  it('repair: the first publish is rejected with issues, the second is accepted', async () => {
    const { session, hooks, recorded } = start('repair');

    await runAll(session);

    const publishes = hooks.finished.filter((event) => event.tool === 'publishSurface');
    expect(publishes.map((event) => event.ok)).toEqual([false, true]);
    expect(recorded.published).toHaveLength(2);
  });

  it('invalid: keeps publishing invalid surfaces until it is stopped', async () => {
    const controller = new AbortController();
    const { session, hooks } = start('invalid', controller.signal, 1);
    await session.runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS });

    const composing = session.runPhase({
      phase: 'composing',
      tools: PHASE_TOOLS.composing,
      limits: LIMITS,
    });
    const rejections = () => hooks.finished.filter((event) => event.tool === 'publishSurface');
    while (rejections().length < 3) await new Promise((resolve) => setTimeout(resolve, 1));
    controller.abort(new Error('enough'));

    await expect(composing).rejects.toThrow('enough');
    expect(rejections().length).toBeGreaterThanOrEqual(3);
    expect(rejections().every((event) => !event.ok)).toBe(true);
  });

  it('invalid: reports the step limit instead of looping past it', async () => {
    const { session } = start('invalid');
    await session.runPhase({ phase: 'gathering', tools: PHASE_TOOLS.gathering, limits: LIMITS });

    const outcome = await session.runPhase({
      phase: 'composing',
      tools: PHASE_TOOLS.composing,
      limits: { ...LIMITS, maxSteps: 3 },
    });

    expect(outcome).toEqual({ stop: 'step_limit' });
  });

  it('tool-failure: a rejected tool call becomes a tool_failed run error', async () => {
    const { phase, hooks } = start('tool-failure');

    await expect(phase('gathering')).rejects.toMatchObject({
      name: AgentRunError.name,
      code: 'tool_failed',
    });
    expect(hooks.finished[0]).toMatchObject({ tool: 'getShipmentEvents', ok: false });
  });

  it('reports the step limit when gathering would exceed it', async () => {
    const { phase } = start('happy');

    expect(await phase('gathering', { ...LIMITS, maxSteps: 2 })).toEqual({
      stop: 'step_limit',
    });
  });

  it('reports the token limit when gathering would exceed it', async () => {
    const { phase } = start('happy');

    expect(await phase('gathering', { ...LIMITS, maxOutputTokens: 80 })).toEqual({
      stop: 'token_limit',
    });
  });

  it('stops before the step that would pass the input budget', async () => {
    const { phase, hooks } = start('happy');

    expect(await phase('gathering', { ...LIMITS, maxInputTokens: 300 })).toEqual({
      stop: 'token_limit',
    });
    expect(hooks.steps).toHaveLength(2);
  });
});

describe('fake runner: abort handling', () => {
  it('slow: stops promptly when aborted mid-step', async () => {
    const controller = new AbortController();
    const { phase } = start('slow', controller.signal);

    const gathering = phase('gathering');
    setTimeout(() => {
      controller.abort(new Error('cancelled'));
    }, 30);
    const startedAt = performance.now();

    await expect(gathering).rejects.toThrow('cancelled');
    expect(performance.now() - startedAt).toBeLessThan(150);
  });

  it('stall: never progresses until aborted', async () => {
    const controller = new AbortController();
    const { phase, hooks } = start('stall', controller.signal);

    const gathering = phase('gathering');
    setTimeout(() => {
      controller.abort(new Error('reaped'));
    }, 20);

    await expect(gathering).rejects.toThrow('reaped');
    expect(hooks.steps).toEqual([]);
  });

  it('runaway: ignores the limits and keeps calling tools until aborted', async () => {
    const controller = new AbortController();
    const { phase, hooks } = start('runaway', controller.signal);
    const record = hooks.onStep.bind(hooks);
    // Stopped by what it did, not by the clock: how many steps fit into a window depends on load.
    hooks.onStep = async (usage) => {
      await record(usage);
      if (hooks.steps.length === 3) controller.abort(new Error('budget'));
    };

    const gathering = phase('gathering', { maxSteps: 1, maxInputTokens: 1, maxOutputTokens: 1 });

    await expect(gathering).rejects.toThrow('budget');
    expect(hooks.steps).toHaveLength(3);
    expect(hooks.steps[0]?.outputTokens).toBe(1000);
  });
});
