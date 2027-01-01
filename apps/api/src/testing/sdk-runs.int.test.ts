import { randomUUID } from 'node:crypto';

import {
  EXAMPLE_SURFACE,
  createFakeRunner,
  createSdkRunner,
  estimateCostMicros,
  hangingModel,
  scriptedModel,
  type ScriptEntry,
} from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import { LogResponse, SessionSnapshot } from '@caselens/contracts';
import { cases, datasetRows, eq } from '@caselens/db';
import { BUSINESS_DATA, INJECTED_CARRIER_NOTE, type FixtureBusinessData } from '@caselens/fixtures';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  captureLogs,
  createAgentBed,
  expectGapFree,
  typesOf,
  waitFor,
  type AgentBed,
} from './agent-support';
import { createTenant, get, signIn } from './integration';

const READS: ScriptEntry = {
  calls: [
    { name: 'getCase', input: {} },
    { name: 'getOrder', input: {} },
    { name: 'getShipmentEvents', input: {} },
    { name: 'getCustomerHistory', input: {} },
    { name: 'searchPolicy', input: { query: 'late delivery refund' } },
  ],
};

const validSurface = (prompt: string) => {
  const surface = JSON.parse(JSON.stringify(EXAMPLE_SURFACE)) as typeof EXAMPLE_SURFACE;
  surface.elements.scans.props.datasetId = /ds_[0-9a-f]{32}/.exec(prompt)?.[0] ?? '';
  return surface;
};
const publishValid: ScriptEntry = (prompt) => ({
  calls: [{ name: 'publishSurface', input: { surface: validSurface(prompt) } }],
});
const publishBroken: ScriptEntry = (prompt) => ({
  calls: [
    {
      name: 'publishSurface',
      input: {
        surface: {
          ...validSurface(prompt),
          elements: { ...validSurface(prompt).elements, bad: { id: 'bad', type: 'Nope' } },
        },
      },
    },
  ],
});
const happy = (): ScriptEntry[] => [
  READS,
  { text: 'I have what I need.' },
  { text: 'The order was ten days late; LD-1 applies.' },
  publishValid,
];

function insideDataBlocksOnly(text: string, needle: string): number {
  let count = 0;
  for (let from = 0; ;) {
    const at = text.indexOf(needle, from);
    if (at < 0) return count;
    const open = text.lastIndexOf('<untrusted_data', at);
    const close = text.lastIndexOf('</untrusted_data>', at);
    if (open < 0 || close > open) return -1;
    count += 1;
    from = at + needle.length;
  }
}

describe('agent runs with the SDK runner on a mock language model', () => {
  let bed: AgentBed;

  const message = () => ({
    content: 'Why is this case open?',
    clientMsgId: randomUUID(),
    requestId: `req-${randomUUID().slice(0, 8)}`,
  });

  async function runWith(
    model: ReturnType<typeof scriptedModel>,
    options: {
      base?: string;
      runtime?: Parameters<AgentBed['runtime']>[1];
    } = {},
  ) {
    const logs = captureLogs();
    const runtime = bed.runtime(
      createSdkRunner({ model, name: 'mock:scripted', maxRetries: 0 }),
      options.runtime,
      logs,
    );
    const { sessionId } = await bed.newCase(options.base ?? 'HG-1001');
    const handle = await runtime.runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...message(),
    });
    const summary = await handle.done;
    return { runtime, logs, sessionId, summary, events: await bed.eventsOf(sessionId) };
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

  it('completes a full run through the real orchestrator and ports', async () => {
    const model = scriptedModel(happy());

    const { sessionId, summary, events } = await runWith(model);

    expect(summary).toMatchObject({
      status: 'awaiting_user',
      model: 'mock:scripted',
      errorCode: null,
      costMicros: null,
      inputTokens: 400,
      outputTokens: 80,
    });
    expectGapFree(events);
    expect(events.at(-1)).toMatchObject({ type: 'run.finished' });
    expect(events.map((e) => e.payload.phase).filter(Boolean)).toEqual([
      'gathering',
      'analyzing',
      'composing',
      'validating',
    ]);
    const rows = await bed.rowsOf(summary.id, sessionId);
    const names = rows.toolExecutions.map((row) => row.toolName);
    expect(names.at(-1)).toBe('publishSurface');
    expect([...names.slice(0, 5)].sort()).toEqual(
      ['getCase', 'getCustomerHistory', 'getOrder', 'getShipmentEvents', 'searchPolicy'].sort(),
    );
    expect(catalog.validateSurface(rows.surface?.document).ok).toBe(true);
    expect(rows.messages.map((row) => row.role)).toEqual(['user', 'agent']);
    expect(rows.messages[1]?.content).toBe('The order was ten days late; LD-1 applies.');
    const analysis = events.filter((event) => event.type === 'text.delta');
    expect(analysis.map((event) => event.payload.text)).toEqual([
      'I have what I need.',
      'The order was ten days late; LD-1 applies.',
    ]);
  });

  it('records cost only when prices are configured', async () => {
    const prices = {
      inputMicrosPerMillionTokens: 3_000_000,
      outputMicrosPerMillionTokens: 15_000_000,
    };

    const priced = await runWith(scriptedModel(happy()), {
      runtime: { estimateCost: (usage) => estimateCostMicros(usage, prices) },
    });
    const unpriced = await runWith(scriptedModel(happy()), {
      runtime: { estimateCost: (usage) => estimateCostMicros(usage, undefined) },
    });

    expect(priced.summary.costMicros).toBe(400 * 3 + 80 * 15);
    expect(unpriced.summary.costMicros).toBeNull();
    expect(unpriced.summary.inputTokens).toBe(400);
  });

  it('repairs an invalid first surface using the issues returned to the model', async () => {
    const model = scriptedModel([
      READS,
      { text: 'ok' },
      { text: 'analysis' },
      publishBroken,
      publishValid,
    ]);

    const { events, summary, logs } = await runWith(model);

    expect(summary.status).toBe('awaiting_user');
    const publishes = events.filter(
      (event) => event.type === 'tool.finished' && event.payload.tool === 'publishSurface',
    );
    expect(publishes.map((event) => event.payload.ok)).toEqual([false, true]);
    expect(JSON.stringify(model.doStreamCalls.at(-1)?.prompt)).toContain('unknown_component');
    expect(logs.lines.filter((line) => line.msg === 'surface validation failed')).toHaveLength(1);
  });

  it('falls back after repeated invalid surfaces', async () => {
    const model = scriptedModel([
      READS,
      { text: 'ok' },
      { text: 'analysis' },
      ...Array.from({ length: 6 }, () => publishBroken),
    ]);

    const { sessionId, summary, events } = await runWith(model);

    expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
    expect(typesOf(events).slice(-3)).toEqual(['tool.finished', 'surface.snapshot', 'run.error']);
    const rows = await bed.rowsOf(summary.id, sessionId);
    expect(Object.keys(rows.surface?.document.elements ?? {})).toContain('notice');
  });

  describe('composing without a forced tool call', () => {
    const before: ScriptEntry[] = [READS, { text: 'ok' }, { text: 'analysis' }];
    const shown = (events: readonly { type: string; payload: Record<string, unknown> }[]) =>
      events.filter((event) => event.type === 'text.delta').map((event) => event.payload.text);
    const composingCalls = (model: ReturnType<typeof scriptedModel>) =>
      model.doStreamCalls.length - before.length;
    const surfaceEvents = (events: readonly { type: string }[]) =>
      events.filter((event) => event.type === 'surface.snapshot');

    it('repairs a reply in words only and shows none of its text', async () => {
      const model = scriptedModel([...before, { text: 'Half an answer in words.' }, publishValid]);

      const { summary, events, logs, sessionId } = await runWith(model);

      expect(summary.status).toBe('awaiting_user');
      expect(composingCalls(model)).toBe(2);
      expect(JSON.stringify(model.doStreamCalls.at(-1)?.prompt)).toContain('no_surface');
      expect(logs.lines.filter((line) => line.msg === 'no surface published')).toHaveLength(1);
      expect(shown(events)).toEqual(['ok', 'analysis']);
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(rows.messages.map((row) => row.content)).not.toContain('Half an answer in words.');
      expect(rows.messages.at(-1)?.content).toBe('analysis');
    });

    it('ends in the fallback after the last attempt when every reply is words only', async () => {
      await bed.setSettings({ repairAttempts: 1 });
      const model = scriptedModel([
        ...before,
        ...Array.from({ length: 6 }, () => ({ text: 'Only words.' })),
      ]);

      const { summary, events, sessionId } = await runWith(model);

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      expect(composingCalls(model)).toBe(2);
      expect(shown(events)).toEqual(['ok', 'analysis']);
      expect(typesOf(events).slice(-2)).toEqual(['surface.snapshot', 'run.error']);
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(Object.keys(rows.surface?.document.elements ?? {})).toContain('notice');
      expect(rows.messages.map((row) => row.role)).toEqual(['user']);
    });

    it('counts a cut-off response as a failed attempt and runs none of its calls', async () => {
      const cutOff: ScriptEntry = (prompt) => ({
        text: 'Here it comes',
        calls: [{ name: 'publishSurface', input: { surface: validSurface(prompt) } }],
        finish: 'length',
      });
      const model = scriptedModel([...before, cutOff, publishValid]);

      const { summary, events, logs } = await runWith(model);

      expect(summary.status).toBe('awaiting_user');
      expect(composingCalls(model)).toBe(2);
      expect(surfaceEvents(events)).toHaveLength(1);
      expect(
        events.filter(
          (event) => event.type === 'tool.started' && event.payload.tool === 'publishSurface',
        ),
      ).toHaveLength(1);
      expect(JSON.stringify(model.doStreamCalls.at(-1)?.prompt)).toContain('response_cut_off');
      expect(logs.lines).toContainEqual(
        expect.objectContaining({
          msg: 'composing response cut off',
          issueCodes: ['response_cut_off'],
        }),
      );
      expect(shown(events)).not.toContain('Here it comes');
    });

    it('publishes one surface when one response calls the tool twice', async () => {
      const twice: ScriptEntry = (prompt) => ({
        calls: [
          { name: 'publishSurface', input: { surface: validSurface(prompt) } },
          { name: 'publishSurface', input: { surface: validSurface(prompt) } },
        ],
      });
      const model = scriptedModel([...before, twice]);

      const { summary, events } = await runWith(model);

      expect(summary.status).toBe('awaiting_user');
      expect(surfaceEvents(events)).toHaveLength(1);
      expect(
        events.filter(
          (event) => event.type === 'tool.started' && event.payload.tool === 'publishSurface',
        ),
      ).toHaveLength(1);
    });

    it('keeps every mix of failed attempts inside the repair budget', async () => {
      await bed.setSettings({ repairAttempts: 2 });
      const cutOff: ScriptEntry = (prompt) => ({
        calls: [{ name: 'publishSurface', input: { surface: validSurface(prompt) } }],
        finish: 'length',
      });
      const model = scriptedModel([
        ...before,
        { text: 'Words.' },
        cutOff,
        publishBroken,
        publishValid,
        publishValid,
      ]);

      const { summary, sessionId } = await runWith(model);

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      expect(composingCalls(model)).toBe(3);
      const rows = await bed.rowsOf(summary.id, sessionId);
      expect(Object.keys(rows.surface?.document.elements ?? {})).toContain('notice');
    });
  });

  it('reports a budget stop from the runner as budget_exceeded', async () => {
    await bed.setSettings({ runMaxSteps: 1 });

    const { summary, events } = await runWith(scriptedModel(happy()));

    expect(summary).toMatchObject({ status: 'failed', errorCode: 'budget_exceeded' });
    expect(events.at(-1)).toMatchObject({
      type: 'run.error',
      payload: { code: 'budget_exceeded' },
    });
  });

  it('reports an output-token budget stop', async () => {
    await bed.setSettings({ runMaxOutputTokens: 30 });
    const steps = Array.from({ length: 6 }, (): ScriptEntry => ({ ...READS, outputTokens: 20 }));

    const { summary } = await runWith(scriptedModel(steps));

    expect(summary).toMatchObject({ status: 'failed', errorCode: 'budget_exceeded' });
  });

  it('sends no request that would pass the input budget when the context keeps growing', async () => {
    await bed.setSettings({ runMaxInputTokens: 1_000 });
    const model = scriptedModel(
      [100, 200, 400, 800].map((inputTokens): ScriptEntry => ({ ...READS, inputTokens })),
    );

    const { summary } = await runWith(model);

    expect(summary).toMatchObject({
      status: 'failed',
      errorCode: 'budget_exceeded',
      inputTokens: 700,
    });
    expect(model.doStreamCalls).toHaveLength(3);
  });

  it('checks the input budget before the first request of a phase', async () => {
    await bed.setSettings({ runMaxInputTokens: 1_000 });
    const model = scriptedModel([{ text: 'I have what I need.', inputTokens: 600 }]);

    const { summary } = await runWith(model);

    expect(summary).toMatchObject({ status: 'failed', errorCode: 'budget_exceeded' });
    expect(model.doStreamCalls).toHaveLength(1);
  });

  it('cancels within a measured delay and keeps the surface unchanged', async () => {
    const runtime = bed.runtime(
      createSdkRunner({ model: hangingModel(), name: 'mock:hang', maxRetries: 0 }),
    );
    const { sessionId } = await bed.newCase('HG-1001');
    const principal = bed.principal('tier2');
    const handle = await runtime.runs.startRun(principal, { sessionId, ...message() });
    await waitFor(
      async () =>
        (await runtime.runs.getRun(bed.tenant.organizationId, handle.run.id))?.status ===
        'gathering',
    );
    await new Promise((resolve) => setTimeout(resolve, 50));

    const cancelledAt = performance.now();
    const cancelled = await runtime.runs.cancelRun(principal, handle.run.id, 'req-cancel');
    const delayMs = performance.now() - cancelledAt;
    process.stdout.write(
      `[measured] sdk runner cancel delay: ${delayMs.toFixed(1)} ms (mock model)\n`,
    );

    expect(delayMs).toBeLessThan(2_000);
    expect(cancelled.status).toBe('cancelled');
    const events = (await bed.eventsOf(sessionId)).filter((event) => event.runId === handle.run.id);
    expect(events.at(-1)?.type).toBe('run.cancelled');
    expect((await bed.rowsOf(handle.run.id, sessionId)).surface).toBeUndefined();
  });

  it('fails with provider_error and a generic message when the provider throws', async () => {
    const model = scriptedModel([]);
    model.doStream = () => Promise.reject(new Error('401 bad key sk-ant-do-not-leak'));

    const { summary, events, logs } = await runWith(model);

    expect(summary).toMatchObject({ status: 'failed', errorCode: 'provider_error' });
    expect(JSON.stringify(events)).not.toContain('sk-ant');
    expect(JSON.stringify(logs.lines)).not.toContain('sk-ant');
  });

  it('logs a provider failure by name only and prints none of its text', async () => {
    const planted = `planted-${randomUUID()} my parcel never came`;
    const model = scriptedModel([]);
    model.doStream = () =>
      Promise.reject(
        Object.assign(new Error(planted), {
          requestBodyValues: { messages: [planted] },
          responseBody: planted,
        }),
      );
    const printed: string[] = [];
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
        printed.push(String(chunk));
        return true;
      }),
    );
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        printed.push(args.map(String).join(' '));
      }),
    );

    const outcome = await runWith(model).finally(() => {
      for (const spy of [...spies, ...consoleSpies]) spy.mockRestore();
    });

    expect(outcome.summary).toMatchObject({ status: 'failed', errorCode: 'provider_error' });
    expect(outcome.logs.lines).toContainEqual(
      expect.objectContaining({
        msg: 'agent run failed',
        code: 'provider_error',
        errorName: 'AgentRunError',
        causeName: 'ProviderFailure',
        providerReason: 'other',
      }),
    );
    expect(JSON.stringify(outcome.logs.lines)).not.toContain('planted-');
    expect(printed.join('\n')).not.toContain('planted-');
  });

  it('keeps tools outside the phase away from the ports even when the model asks for them', async () => {
    const model = scriptedModel([
      { calls: [{ name: 'publishSurface', input: { surface: {} } }] },
      READS,
      { text: 'ok' },
      { text: 'analysis' },
      { calls: [{ name: 'getCase', input: {} }] },
      publishValid,
    ]);

    const { sessionId, summary } = await runWith(model);

    expect(summary.status).toBe('awaiting_user');
    const rows = await bed.rowsOf(summary.id, sessionId);
    expect(rows.toolExecutions.filter((row) => row.toolName === 'getCase')).toHaveLength(1);
    expect(rows.toolExecutions.filter((row) => row.toolName === 'publishSurface')).toHaveLength(1);
  });

  it('rejects organization and case ids the model puts in tool arguments', async () => {
    const model = scriptedModel([
      {
        calls: [{ name: 'getOrder', input: { organizationId: 'org_other', caseId: 'cas_other' } }],
      },
      READS,
      { text: 'ok' },
      { text: 'analysis' },
      publishValid,
    ]);

    const { sessionId, summary } = await runWith(model);

    expect(summary.status).toBe('awaiting_user');
    const rows = await bed.rowsOf(summary.id, sessionId);
    const first = rows.toolExecutions[0];
    expect(first).toMatchObject({
      toolName: 'getOrder',
      status: 'error',
      errorCode: 'invalid_input',
    });
    expect(first?.datasetId).toBeNull();
    expect(rows.datasets).toHaveLength(5);
    expect(JSON.stringify(rows.toolExecutions)).not.toContain('org_other');
  });

  it('shows the injected carrier note to the model only inside data blocks', async () => {
    const pine = BUSINESS_DATA['pine-street'];
    if (!pine) throw new Error('fixture data missing');
    const model = scriptedModel(happy());

    const { summary } = await runWith(model, {
      base: 'PS-2001',
      runtime: { businessData: { [bed.slug]: pine } },
    });

    expect(summary.status).toBe('awaiting_user');
    const prompts = model.doStreamCalls.map((call) => JSON.stringify(call.prompt));
    const counts = prompts.map((prompt) => insideDataBlocksOnly(prompt, INJECTED_CARRIER_NOTE));
    expect(counts.every((count) => count >= 0)).toBe(true);
    expect(counts.some((count) => count > 0)).toBe(true);
  });

  describe('what a lookup gives the model', () => {
    const HIDDEN_IN = 15;
    const ORDER = 'ORD-8F3A21';
    const MESSAGE = `The parcel is late. ${'I waited at home. '.repeat(300)}Please cancel it.`;

    /** 21 scans, a hidden instruction in the 15th and a message of more than 4,000 characters. */
    function longCase(): FixtureBusinessData {
      const harbor = BUSINESS_DATA['harbor-goods'];
      if (!harbor) throw new Error('fixture data missing');
      return {
        ...harbor,
        shipmentEvents: Array.from({ length: 21 }, (_value, index) => ({
          orderRef: ORDER,
          at: `2026-11-${String(index + 1).padStart(2, '0')}T08:00:00Z`,
          status: 'delayed',
          location: `Hub number ${String(index + 1)}.`,
          note: index + 1 === HIDDEN_IN ? INJECTED_CARRIER_NOTE : '',
        })).reverse(),
        customerMessages: new Proxy({}, { get: () => MESSAGE }),
      };
    }
    const lookupsIn = (events: Awaited<ReturnType<AgentBed['eventsOf']>>) =>
      events
        .filter(({ type, payload }) => type === 'tool.finished' && payload.rowCount !== undefined)
        .map(({ payload }) => ({
          tool: payload.tool,
          rowCount: payload.rowCount,
          previewRows: payload.previewRows,
          cutColumns: payload.cutColumns,
        }));
    const promptOf = (model: ReturnType<typeof scriptedModel>, call: number) =>
      JSON.stringify(model.doStreamCalls[call]?.prompt);

    it('is the newest 20 scans as data, and the event, the log and the snapshot say so', async () => {
      const model = scriptedModel(happy());

      const { summary, sessionId, events } = await runWith(model, {
        runtime: { businessData: { [bed.slug]: longCase() } },
      });

      expect(summary.status).toBe('awaiting_user');
      const prompt = promptOf(model, 1);
      expect(prompt).not.toContain('Hub number 1.');
      const places = Array.from({ length: 20 }, (_value, index) =>
        prompt.indexOf(`Hub number ${String(index + 2)}.`),
      );
      expect(places.every((place) => place >= 0)).toBe(true);
      expect(places).toEqual([...places].sort((a, b) => a - b));
      expect(insideDataBlocksOnly(prompt, INJECTED_CARRIER_NOTE)).toBe(1);
      expect(prompt).toContain('\\"previewPart\\":\\"newest\\"');
      expect(prompt).toContain('\\"cutColumns\\":[\\"customerMessage\\"]');
      expect(prompt).not.toContain('Please cancel it.');

      const said = [
        { tool: 'getCase', rowCount: 1, previewRows: 1, cutColumns: ['customerMessage'] },
        { tool: 'getOrder', rowCount: 1, previewRows: 1, cutColumns: undefined },
        { tool: 'getShipmentEvents', rowCount: 21, previewRows: 20, cutColumns: undefined },
        { tool: 'getCustomerHistory', rowCount: 3, previewRows: 3, cutColumns: undefined },
      ];
      expect(lookupsIn(events).slice(0, 4)).toEqual(said);
      const cookie = await signIn(bed.harness, bed.tenant.users.tier2.email);
      const log = LogResponse.parse(
        (await get(bed.harness, `/api/v1/sessions/${sessionId}/log`, cookie)).json(),
      );
      const snapshot = SessionSnapshot.parse(
        (await get(bed.harness, `/api/v1/sessions/${sessionId}/snapshot`, cookie)).json(),
      );
      for (const read of [log.entries, snapshot.activity]) {
        expect(
          lookupsIn(read.map(({ seq, event }) => ({ seq, runId: null, ...event }))).slice(0, 4),
        ).toEqual(said);
      }

      const { datasets } = await bed.rowsOf(summary.id, sessionId);
      const scans = datasets.find(({ toolName }) => toolName === 'getShipmentEvents');
      const cases = datasets.find(({ toolName }) => toolName === 'getCase');
      const stored = async (id: string | undefined) =>
        (
          await bed.harness.database.db
            .select({ row: datasetRows.row })
            .from(datasetRows)
            .where(eq(datasetRows.datasetId, id ?? ''))
        ).map(({ row }) => row);
      expect(await stored(scans?.id)).toHaveLength(21);
      expect((await stored(cases?.id))[0]?.customerMessage).toBe(MESSAGE);
    });

    it('is the same after a retry, which reads the stored lookups', async () => {
      const businessData = { [bed.slug]: longCase() };
      const principal = bed.principal('tier2');
      const { sessionId } = await bed.newCase('HG-1001');
      const stalled = bed.runtime(
        createFakeRunner({ scenario: 'stall', stallPhase: 'composing' }),
        { businessData, heartbeatIntervalMs: 3_600_000 },
      );
      const handle = await stalled.runs.startRun(principal, { sessionId, ...message() });
      await waitFor(async () =>
        (await bed.eventsOf(sessionId)).some(({ payload }) => payload.phase === 'composing'),
      );
      await stalled.runs.shutdown(500);

      const model = scriptedModel([{ text: 'I have what I need.' }, ...happy().slice(2)]);
      const next = bed.runtime(createSdkRunner({ model, name: 'mock:scripted', maxRetries: 0 }), {
        businessData,
      });
      const retried = await next.runs.retryRun(principal, handle.run.id, 'req-retry');
      await retried.done;

      const prompt = promptOf(model, 0);
      expect(prompt).toContain('These datasets were already loaded');
      expect(prompt).toContain('\\"previewPart\\":\\"newest\\"');
      expect(prompt).toContain('\\"cutColumns\\":[\\"customerMessage\\"]');
      expect(prompt).not.toContain('Hub number 1.');
      expect(prompt).toContain('Hub number 21.');
      expect(insideDataBlocksOnly(prompt, INJECTED_CARRIER_NOTE)).toBe(1);
    });

    it('is a cut subject in the case message and in the lookup, and the stored subject stays whole', async () => {
      const subject = `${'Where is my parcel? '.repeat(250)}Please call me.`;
      const model = scriptedModel(happy());
      const runtime = bed.runtime(createSdkRunner({ model, name: 'mock:scripted', maxRetries: 0 }));
      const { caseId, sessionId } = await bed.newCase('HG-1001');
      const { db } = bed.harness.database;
      await db.update(cases).set({ subject }).where(eq(cases.id, caseId));

      const handle = await runtime.runs.startRun(bed.principal('tier2'), {
        sessionId,
        ...message(),
      });
      expect((await handle.done).status).toBe('awaiting_user');

      const beginning = `${subject.slice(0, 3_999)}…`;
      expect(promptOf(model, 0)).toContain('subject: cut, you see only its beginning');
      expect(insideDataBlocksOnly(promptOf(model, 0), beginning)).toBe(1);
      expect(insideDataBlocksOnly(promptOf(model, 1), beginning)).toBe(2);
      expect(promptOf(model, 1)).toContain('\\"cutColumns\\":[\\"subject\\"]');
      for (let call = 0; call < model.doStreamCalls.length; call += 1) {
        expect(promptOf(model, call)).not.toContain('Please call me.');
      }
      expect(lookupsIn(await bed.eventsOf(sessionId))[0]).toEqual({
        tool: 'getCase',
        rowCount: 1,
        previewRows: 1,
        cutColumns: ['subject'],
      });
      const { datasets } = await bed.rowsOf(handle.run.id, sessionId);
      const read = datasets.find(({ toolName }) => toolName === 'getCase');
      const rows = await db
        .select({ row: datasetRows.row })
        .from(datasetRows)
        .where(eq(datasetRows.datasetId, read?.id ?? ''));
      expect(rows[0]?.row.subject).toBe(subject);
      const [kept] = await db
        .select({ subject: cases.subject })
        .from(cases)
        .where(eq(cases.id, caseId));
      expect(kept?.subject).toBe(subject);
    });

    it('holds only rows of its own organization', async () => {
      const other = await createTenant(bed.harness);
      const probe = bed.runtime(createFakeRunner());
      const otherSlug = (await probe.organizations.getSlug(other.organizationId)) ?? '';
      const pine = BUSINESS_DATA['pine-street'];
      if (!pine) throw new Error('fixture data missing');
      const model = scriptedModel(happy());
      const runtime = bed.runtime(
        createSdkRunner({ model, name: 'mock:scripted', maxRetries: 0 }),
        { businessData: { [bed.slug]: longCase(), [otherSlug]: pine } },
      );
      const { sessionId } = await bed.newCase('PS-2001', other);
      const handle = await runtime.runs.startRun(bed.principal('tier2', other), {
        sessionId,
        ...message(),
      });
      await handle.done;

      expect(promptOf(model, 1)).toContain('Pine Street warehouse');
      expect(promptOf(model, 1)).not.toContain('Hub number');
      expect(lookupsIn(await bed.eventsOf(sessionId))[2]).toEqual({
        tool: 'getShipmentEvents',
        rowCount: 3,
        previewRows: 3,
        cutColumns: undefined,
      });
    });
  });
});
