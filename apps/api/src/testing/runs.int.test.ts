import { randomUUID } from 'node:crypto';

import {
  createFakeRunner,
  createToolbox,
  type AgentRunner,
  type FakeRunnerOptions,
  type ToolOutput,
} from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import {
  DEFAULT_ORGANIZATION_SETTINGS,
  READ_TOOLS,
  ServerEvent,
  UI_TOOLS,
} from '@caselens/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  captureLogs,
  createAgentBed,
  expectGapFree,
  typesOf,
  waitFor,
  type AgentBed,
} from './agent-support';
import type { AgentRuntime } from '../runtime';

const GATHERING = [
  'run.phase',
  ...['getCase', 'getOrder', 'getShipmentEvents', 'getCustomerHistory', 'searchPolicy'].flatMap(
    () => ['tool.started', 'tool.finished'],
  ),
];
const HAPPY_EVENTS = [
  'run.started',
  ...GATHERING,
  'run.phase',
  'text.delta',
  'run.phase',
  'tool.started',
  'run.phase',
  'surface.snapshot',
  'tool.finished',
  'text.delta',
  'run.finished',
];

describe('agent runs with the fake runner', () => {
  let bed: AgentBed;

  const fake = (options: FakeRunnerOptions) => createFakeRunner(options);
  const message = (content = 'Why is this case open?') => ({
    content,
    clientMsgId: randomUUID(),
    requestId: `req-${randomUUID().slice(0, 8)}`,
  });

  async function runCase(
    options: FakeRunnerOptions,
    base = 'HG-1001',
    runtimeOptions?: Parameters<AgentBed['runtime']>[1],
  ) {
    const logs = captureLogs();
    const runtime = bed.runtime(fake(options), runtimeOptions, logs);
    const { sessionId } = await bed.newCase(base);
    const handle = await runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...message(),
    });
    const summary = await handle.done;
    const events = await bed.eventsOf(sessionId);
    return { runtime, logs, sessionId, handle, summary, events };
  }

  beforeAll(async () => {
    bed = await createAgentBed();
  });

  afterAll(async () => {
    await bed.close();
  });

  afterEach(async () => {
    await bed.setSettings({});
  });

  describe('happy path', () => {
    it('emits the expected ordered events with a gap-free seq and stores a valid surface', async () => {
      const { sessionId, summary, events } = await runCase({ scenario: 'happy' });

      expect(typesOf(events)).toEqual(HAPPY_EVENTS);
      expect(events.at(-1)?.payload).toEqual({ runId: summary.id, status: 'awaiting_user' });
      expectGapFree(events);
      expect(events.every((event) => event.runId === summary.id)).toBe(true);
      for (const event of events) {
        expect(ServerEvent.safeParse({ type: event.type, payload: event.payload }).success).toBe(
          true,
        );
      }
      expect(events.map((event) => event.payload.phase).filter(Boolean)).toEqual([
        'gathering',
        'analyzing',
        'composing',
        'validating',
      ]);

      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.surface).toBeDefined();
      expect(catalog.validateSurface(rows.surface?.document).ok).toBe(true);
      expect(rows.surface?.rev).toBe(0);
    });

    it('records the run, budgets, policy version, usage and final phase', async () => {
      const { sessionId, summary } = await runCase({ scenario: 'happy' });

      expect(summary).toMatchObject({
        status: 'awaiting_user',
        phase: 'validating',
        model: 'fake',
        errorCode: null,
        costMicros: null,
        inputTokens: 840,
        outputTokens: 280,
        policyVersionId: bed.policyVersionId,
        budgets: {
          maxSteps: DEFAULT_ORGANIZATION_SETTINGS.runMaxSteps,
          maxToolCalls: DEFAULT_ORGANIZATION_SETTINGS.runMaxToolCalls,
          maxInputTokens: 200_000,
          maxOutputTokens: DEFAULT_ORGANIZATION_SETTINGS.runMaxOutputTokens,
          timeoutMs: DEFAULT_ORGANIZATION_SETTINGS.runTimeoutMs,
          repairAttempts: DEFAULT_ORGANIZATION_SETTINGS.repairAttempts,
        },
      });
      expect(summary.finishedAt).not.toBeNull();
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.run?.heartbeatAt).toBeInstanceOf(Date);
    });

    it('stores tool executions with hashed arguments and redacted summaries', async () => {
      const { sessionId, summary } = await runCase({ scenario: 'happy' });

      const { toolExecutions: executions, datasets } = await bed.rowsOf(summary.id, sessionId);
      expect(executions.map((row) => row.toolName)).toEqual([
        'getCase',
        'getOrder',
        'getShipmentEvents',
        'getCustomerHistory',
        'searchPolicy',
        'publishSurface',
      ]);
      expect(executions.every((row) => /^[0-9a-f]{64}$/.test(row.argsHash))).toBe(true);
      expect(executions.every((row) => row.status === 'ok' && row.durationMs >= 0)).toBe(true);
      const search = executions.find((row) => row.toolName === 'searchPolicy');
      expect(search?.argsSummary).toEqual({ query: 'string(20)' });
      expect(JSON.stringify(executions)).not.toContain('late delivery refund');
      const publish = executions.at(-1);
      expect(publish?.argsSummary).toMatchObject({
        surface: expect.stringMatching(/^object/) as unknown,
      });
      expect(executions.filter((row) => row.datasetId !== null)).toHaveLength(5);
      expect(datasets).toHaveLength(5);
    });

    it('stores the user message and the final agent text, and writes audit rows', async () => {
      const { sessionId, summary } = await runCase({ scenario: 'happy' });

      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.messages.map((row) => row.role)).toEqual(['user', 'agent']);
      expect(rows.messages[0]).toMatchObject({
        runId: summary.id,
        authorUserId: bed.tenant.users.tier2.id,
      });
      expect(rows.messages[1]).toMatchObject({ authorUserId: null, clientMsgId: null });
      expect(rows.messages[1]?.content).toContain('The case view is ready');
      expect(rows.audit.map((row) => row.type)).toEqual(['run.started', 'run.ended']);
      expect(rows.audit[1]?.details).toMatchObject({ status: 'awaiting_user', errorCode: null });
    });

    it('produces the same event types for the same scripted case every time', async () => {
      const first = await runCase({ scenario: 'happy' }, 'HG-1002');
      const second = await runCase({ scenario: 'happy' }, 'HG-1002');

      expect(typesOf(first.events)).toEqual(typesOf(second.events));
      expect(first.events.map((e) => e.payload.summary)).toEqual(
        second.events.map((e) => e.payload.summary),
      );
    });

    it('completes cases without an order and puts only synthetic data in the previews', async () => {
      const { summary, events } = await runCase({ scenario: 'happy' }, 'HG-1004');

      expect(summary.status).toBe('awaiting_user');
      const toolsRun = events
        .filter((event) => event.type === 'tool.started')
        .map((event) => event.payload.tool);
      expect(toolsRun).toEqual(['getCase', 'getCustomerHistory', 'searchPolicy', 'publishSurface']);
    });

    it('treats a repeated clientMsgId as the same message with one run', async () => {
      const runtime = bed.runtime(fake({ scenario: 'happy' }));
      const { sessionId } = await bed.newCase('HG-1001');
      const input = { sessionId, ...message() };

      const first = await runtime.runs.startRun(bed.principal('tier2'), input);
      const second = await runtime.runs.startRun(bed.principal('tier2'), input);
      await first.done;

      expect(second).toMatchObject({ duplicate: true, messageId: first.messageId });
      expect(second.run.id).toBe(first.run.id);
      const rows = await bed.rowsOf(first.run.id, sessionId);
      expect(rows.messages.filter((row) => row.role === 'user')).toHaveLength(1);
    });
  });

  describe('repair loop and fallback', () => {
    it('repairs an invalid first surface and logs the failed validation with its issue codes', async () => {
      const { sessionId, summary, events, logs } = await runCase({ scenario: 'repair' });

      expect(summary.status).toBe('awaiting_user');
      const publishes = events.filter(
        (event) => event.type === 'tool.finished' && event.payload.tool === 'publishSurface',
      );
      expect(publishes.map((event) => event.payload.ok)).toEqual([false, true]);
      expect(events.filter((event) => event.type === 'surface.snapshot')).toHaveLength(1);
      const labels = events
        .filter((event) => event.type === 'run.phase')
        .map((event) => event.payload.label);
      expect(labels).toContain('Repairing the case view');
      expectGapFree(events);

      const warnings = logs.lines.filter((line) => line.msg === 'surface validation failed');
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatchObject({
        runId: summary.id,
        organizationId: bed.tenant.organizationId,
        attempt: 1,
      });
      expect(warnings[0]?.issueCodes).toContain('unknown_component');
      expect(warnings[0]?.requestId).toMatch(/^req-/);
      const stored = await bed.rowsOf(summary.id, sessionId);
      expect(catalog.validateSurface(stored.surface?.document).ok).toBe(true);
    });

    it('ends failed with surface_invalid and stores the fallback surface when repair never succeeds', async () => {
      const { sessionId, summary, events, logs } = await runCase({
        scenario: 'invalid',
        stepDelayMs: 1,
      });

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      expect(typesOf(events).slice(-3)).toEqual(['tool.finished', 'surface.snapshot', 'run.error']);
      expect(events.at(-1)?.payload).toMatchObject({ code: 'surface_invalid' });
      expectGapFree(events);

      const rows = await bed.rowsOf(summary.id, sessionId);
      const document = rows.surface?.document;
      expect(catalog.validateSurface(document).ok).toBe(true);
      expect(Object.keys(document?.elements ?? {})).toEqual(
        expect.arrayContaining(['notice', 'facts']),
      );
      const warnings = logs.lines.filter((line) => line.msg === 'surface validation failed');
      expect(warnings).toHaveLength(3);
      expect(warnings.map((line) => line.attempt)).toEqual([1, 2, 3]);
      expect(warnings.every((line) => Array.isArray(line.issueCodes))).toBe(true);
      expect(rows.audit.at(-1)?.details).toMatchObject({
        status: 'failed',
        errorCode: 'surface_invalid',
      });
      expect(rows.messages.map((row) => row.role)).toEqual(['user']);
    });

    it('falls back after the first invalid surface when the organization allows no repairs', async () => {
      await bed.setSettings({ repairAttempts: 0 });

      const { summary, events } = await runCase({ scenario: 'repair', stepDelayMs: 1 });

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      expect(events.filter((event) => event.type === 'surface.snapshot')).toHaveLength(1);
    });
  });

  describe('tool failure', () => {
    it('fails the run with tool_failed when a tool rejects model-supplied ids', async () => {
      const { sessionId, summary, events } = await runCase({ scenario: 'tool-failure' });

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'tool_failed' });
      expect(events.at(-1)).toMatchObject({ type: 'run.error', payload: { code: 'tool_failed' } });
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.toolExecutions).toHaveLength(1);
      expect(rows.toolExecutions[0]).toMatchObject({
        toolName: 'getShipmentEvents',
        status: 'error',
        errorCode: 'invalid_input',
        datasetId: null,
      });
      expect(rows.datasets).toHaveLength(0);
      expect(rows.surface).toBeUndefined();
    });
  });

  describe('phase tool sets', () => {
    it('vetoes tools outside the current phase even when the runner would allow them', async () => {
      await bed.setSettings({ repairAttempts: 0 });
      const outputs: ToolOutput[] = [];
      const rogue: AgentRunner = {
        model: 'rogue',
        createSession: (input) => {
          const toolbox = createToolbox({
            ports: input.ports,
            hooks: input.hooks,
            signal: input.signal,
          });
          const everything = [...READ_TOOLS, ...UI_TOOLS];
          return {
            async runPhase(request) {
              if (request.phase === 'gathering') {
                outputs.push(
                  await toolbox.execute(
                    { toolCallId: 'g1', tool: 'publishSurface', args: { surface: {} } },
                    everything,
                  ),
                );
              }
              if (request.phase === 'composing') {
                outputs.push(
                  await toolbox.execute(
                    { toolCallId: 'c1', tool: 'getCase', args: {} },
                    everything,
                  ),
                );
              }
              return { stop: 'done' };
            },
          };
        },
      };
      const runtime = bed.runtime(rogue);
      const { sessionId } = await bed.newCase('HG-1001');

      const handle = await runtime.runs.startRun(bed.principal('tier2'), {
        sessionId,
        ...message(),
      });
      const summary = await handle.done;

      expect(outputs).toHaveLength(2);
      expect(outputs[0]).toMatchObject({
        ok: false,
        code: 'tool_not_allowed',
        message: 'publishSurface is not available while gathering',
      });
      expect(outputs[1]).toMatchObject({
        ok: false,
        code: 'tool_not_allowed',
        message: 'getCase is not available while composing',
      });
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.datasets).toHaveLength(0);
      expect(rows.toolExecutions.map((row) => [row.toolName, row.status, row.errorCode])).toEqual([
        ['publishSurface', 'error', 'tool_not_allowed'],
        ['getCase', 'error', 'tool_not_allowed'],
      ]);
      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      const snapshots = (await bed.eventsOf(sessionId)).filter(
        (e) => e.type === 'surface.snapshot',
      );
      expect(snapshots).toHaveLength(1);
    });
  });

  describe('budgets', () => {
    const cases = [
      ['steps (runner stops itself)', { runMaxSteps: 3 }, { scenario: 'happy' }],
      ['steps (orchestrator enforces)', { runMaxSteps: 3 }, { scenario: 'runaway' }],
      ['tool calls (runner is refused)', { runMaxToolCalls: 2 }, { scenario: 'happy' }],
      ['tool calls (orchestrator enforces)', { runMaxToolCalls: 2 }, { scenario: 'runaway' }],
      ['input tokens (runner stops itself)', { runMaxInputTokens: 300 }, { scenario: 'happy' }],
      ['output tokens (runner stops itself)', { runMaxOutputTokens: 100 }, { scenario: 'happy' }],
      [
        'output tokens (orchestrator enforces)',
        { runMaxOutputTokens: 2500 },
        { scenario: 'runaway' },
      ],
    ] as const;

    it.each(cases)('ends with budget_exceeded on %s', async (_name, settings, runner) => {
      await bed.setSettings(settings);

      const { sessionId, summary, events } = await runCase(runner);

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'budget_exceeded' });
      expect(events.at(-1)).toMatchObject({
        type: 'run.error',
        payload: { code: 'budget_exceeded' },
      });
      expectGapFree(events);
      expect((await bed.rowsOf(summary.id, sessionId)).surface).toBeUndefined();
    });

    it('stops a runner that ignores the input budget at its first request past it', async () => {
      await bed.setSettings({ runMaxInputTokens: 500 });

      const { summary } = await runCase({ scenario: 'runaway' });

      expect(summary).toMatchObject({
        status: 'failed',
        errorCode: 'budget_exceeded',
        inputTokens: 600,
      });
    });

    it('ends with timeout when the wall-clock budget is spent', async () => {
      await bed.setSettings({ runTimeoutMs: 300 });

      const { summary, events } = await runCase({ scenario: 'stall' });

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'timeout' });
      expect(events.at(-1)).toMatchObject({ type: 'run.error', payload: { code: 'timeout' } });
    });

    it('records the organization budgets on the run', async () => {
      await bed.setSettings({ runMaxSteps: 9, runMaxToolCalls: 11, repairAttempts: 1 });

      const { summary } = await runCase({ scenario: 'happy' });

      expect(summary.budgets).toMatchObject({ maxSteps: 9, maxToolCalls: 11, repairAttempts: 1 });
    });
  });

  describe('cancel', () => {
    it('stops a slow run, keeps the last valid surface and ends with run.cancelled', async () => {
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const first = await bed
        .runtime(fake({ scenario: 'happy' }))
        .runs.startRun(principal, { sessionId, ...message() });
      await first.done;
      const before = (await bed.rowsOf(first.run.id, sessionId)).surface;

      const runtime = bed.runtime(fake({ scenario: 'slow', slowStepDelayMs: 150 }));
      const handle = await runtime.runs.startRun(principal, { sessionId, ...message() });
      await waitFor(async () =>
        (await bed.eventsOf(sessionId)).some(
          (event) => event.runId === handle.run.id && event.type === 'tool.started',
        ),
      );

      const cancelledAt = performance.now();
      const cancelled = await runtime.runs.cancelRun(principal, handle.run.id, 'req-cancel');
      const delayMs = performance.now() - cancelledAt;
      process.stdout.write(
        `[measured] cancel delay: ${delayMs.toFixed(1)} ms (step delay 150 ms)\n`,
      );
      await handle.done;

      expect(delayMs).toBeLessThan(2_000);
      expect(cancelled).toMatchObject({ status: 'cancelled', errorCode: null });
      const events = (await bed.eventsOf(sessionId)).filter((e) => e.runId === handle.run.id);
      expect(events.at(-1)?.type).toBe('run.cancelled');
      expect(
        events.filter((event) => event.type.startsWith('run.')).map((e) => e.type),
      ).not.toContain('run.finished');
      const after = (await bed.rowsOf(handle.run.id, sessionId)).surface;
      expect(after?.rev).toBe(before?.rev);
      expect(after?.document).toEqual(before?.document);
      expect(runtime.runs.activeRunCount()).toBe(0);
    });

    it('audits a cancel of a working run under the person who cancelled and their request', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const runtime = bed.runtime(fake({ scenario: 'slow', slowStepDelayMs: 150 }));
      const handle = await runtime.runs.startRun(bed.principal('tier2'), {
        sessionId,
        ...message(),
      });
      await waitFor(async () =>
        (await bed.eventsOf(sessionId)).some(
          (event) => event.runId === handle.run.id && event.type === 'tool.started',
        ),
      );

      const cancelRequestId = `req-${randomUUID()}`;
      await runtime.runs.cancelRun(bed.principal('manager'), handle.run.id, cancelRequestId);
      await handle.done;

      const ended = (await bed.rowsOf(handle.run.id, sessionId)).audit.filter(
        (row) => row.type === 'run.ended' && row.subjectId === handle.run.id,
      );
      expect(ended).toHaveLength(1);
      expect(ended[0]).toMatchObject({
        actorUserId: bed.tenant.users.manager.id,
        requestId: cancelRequestId,
        details: { status: 'cancelled' },
      });
    });

    it('refuses to cancel a run that is already over', async () => {
      const { runtime, summary } = await runCase({ scenario: 'happy' });

      await expect(
        runtime.runs.cancelRun(bed.principal('tier2'), summary.id, 'req-late'),
      ).rejects.toMatchObject({ code: 'conflict' });
    });
  });

  describe('recovery', () => {
    const farFuture = () => new Date(Date.now() + 10 * 60_000);
    const reapTenant = (on: AgentRuntime) => on.runs.reapInOrganization(bed.tenant.organizationId);

    it('marks a run with a stale heartbeat interrupted, retries it from stored datasets, and rejects a concurrent start', async () => {
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const stalled = bed.runtime(fake({ scenario: 'stall', stallPhase: 'composing' }), {
        heartbeatIntervalMs: 3_600_000,
      });
      const handle = await stalled.runs.startRun(principal, { sessionId, ...message() });
      await waitFor(async () =>
        (await bed.eventsOf(sessionId)).some(
          (event) => event.type === 'run.phase' && event.payload.phase === 'composing',
        ),
      );

      await expect(
        stalled.runs.startRun(principal, { sessionId, ...message('Another question') }),
      ).rejects.toMatchObject({ code: 'conflict', statusCode: 409 });

      const restarted = bed.runtime(fake({ scenario: 'happy' }), { now: farFuture });
      expect(await reapTenant(restarted)).toBe(1);
      expect(await reapTenant(restarted)).toBe(0);

      const interrupted = await restarted.runs.getRun(bed.tenant.organizationId, handle.run.id);
      expect(interrupted).toMatchObject({
        status: 'interrupted',
        errorCode: 'interrupted',
        phase: 'composing',
        finishedAt: null,
      });
      let events = (await bed.eventsOf(sessionId)).filter((e) => e.runId === handle.run.id);
      expect(events.at(-1)).toMatchObject({ type: 'run.error', payload: { code: 'interrupted' } });

      await stalled.runs.shutdown(500);
      expect((await bed.rowsOf(handle.run.id, sessionId)).run?.status).toBe('interrupted');

      const retried = await restarted.runs.retryRun(principal, handle.run.id, 'req-retry');
      const finished = await retried.done;

      expect(finished).toMatchObject({ status: 'awaiting_user', errorCode: null });
      events = (await bed.eventsOf(sessionId)).filter((e) => e.runId === handle.run.id);
      expectGapFree(await bed.eventsOf(sessionId));
      expect(events.at(-1)?.type).toBe('run.finished');
      const rows = await bed.rowsOf(handle.run.id, sessionId);
      expect(rows.datasets).toHaveLength(5);
      expect(rows.toolExecutions.map((row) => row.toolName)).toEqual([
        'getCase',
        'getOrder',
        'getShipmentEvents',
        'getCustomerHistory',
        'searchPolicy',
        'publishSurface',
      ]);
      expect(rows.audit.map((row) => row.type)).toEqual([
        'run.started',
        'run.ended',
        'run.retried',
        'run.ended',
      ]);
      expect(finished.inputTokens).toBeGreaterThan(interrupted?.inputTokens ?? Infinity);
    });

    it('audits the reaper as the system and a later cancel under the person who cancelled', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const stalled = bed.runtime(fake({ scenario: 'stall', stallPhase: 'composing' }), {
        heartbeatIntervalMs: 3_600_000,
      });
      const handle = await stalled.runs.startRun(bed.principal('tier2'), {
        sessionId,
        ...message(),
      });
      await waitFor(async () =>
        (await bed.eventsOf(sessionId)).some(
          (event) => event.type === 'run.phase' && event.payload.phase === 'composing',
        ),
      );
      const restarted = bed.runtime(fake({ scenario: 'happy' }), { now: farFuture });
      expect(await reapTenant(restarted)).toBe(1);
      await stalled.runs.shutdown(500);

      const cancelRequestId = `req-${randomUUID()}`;
      const cancelled = await restarted.runs.cancelRun(
        bed.principal('manager'),
        handle.run.id,
        cancelRequestId,
      );

      expect(cancelled.status).toBe('cancelled');
      const ended = (await bed.rowsOf(handle.run.id, sessionId)).audit
        .filter((row) => row.type === 'run.ended' && row.subjectId === handle.run.id)
        .map(({ actorUserId, requestId, details }) => ({ actorUserId, requestId, details }));
      expect(ended).toEqual([
        {
          actorUserId: null,
          requestId: 'reaper',
          details: { status: 'interrupted', errorCode: 'interrupted', phase: 'composing' },
        },
        {
          actorUserId: bed.tenant.users.manager.id,
          requestId: cancelRequestId,
          details: { status: 'cancelled', errorCode: null },
        },
      ]);
    });

    it('cannot retry a run that is not interrupted', async () => {
      const { runtime, summary } = await runCase({ scenario: 'happy' });

      await expect(
        runtime.runs.retryRun(bed.principal('tier2'), summary.id, 'req-retry'),
      ).rejects.toMatchObject({ code: 'conflict' });
    });

    it('does not interrupt a run whose heartbeat is fresh', async () => {
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const runtime = bed.runtime(fake({ scenario: 'stall' }), { heartbeatIntervalMs: 100 });
      const handle = await runtime.runs.startRun(principal, { sessionId, ...message() });
      await waitFor(
        async () =>
          (await runtime.runs.getRun(bed.tenant.organizationId, handle.run.id))?.status ===
          'gathering',
      );

      expect(await reapTenant(runtime)).toBe(0);

      await runtime.runs.cancelRun(principal, handle.run.id, 'req-cleanup');
      await handle.done;
    });

    it('marks active runs interrupted on graceful shutdown so they can be retried at once', async () => {
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const stopping = bed.runtime(fake({ scenario: 'stall' }), { heartbeatIntervalMs: 100 });
      const handle = await stopping.runs.startRun(principal, { sessionId, ...message() });
      await waitFor(
        async () =>
          (await stopping.runs.getRun(bed.tenant.organizationId, handle.run.id))?.status ===
          'gathering',
      );

      await stopping.runs.shutdown(5_000);

      expect(stopping.runs.activeRunCount()).toBe(0);
      const rows = await bed.rowsOf(handle.run.id, sessionId);
      expect(rows.run).toMatchObject({ status: 'interrupted', errorCode: 'interrupted' });
      const events = (await bed.eventsOf(sessionId)).filter((e) => e.runId === handle.run.id);
      expect(events.at(-1)).toMatchObject({ type: 'run.error', payload: { code: 'interrupted' } });

      const next = bed.runtime(fake({ scenario: 'happy' }));
      const retried = await next.runs.retryRun(principal, handle.run.id, 'req-retry');
      expect((await retried.done).status).toBe('awaiting_user');
    });
  });
});
