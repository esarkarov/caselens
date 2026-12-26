import { PHASE_TOOLS, type ToolName } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { createRecordedHooks, createRecordedPorts } from './test-ports';
import { createToolbox, modelView } from './tools';

const setup = (decide?: Parameters<typeof createRecordedHooks>[0]) => {
  const recorded = createRecordedPorts();
  const hooks = createRecordedHooks(decide);
  const toolbox = createToolbox({
    ports: recorded.ports,
    hooks,
    signal: new AbortController().signal,
  });
  const run = (tool: ToolName, args: unknown, allowed = PHASE_TOOLS.gathering) =>
    toolbox.execute({ toolCallId: `c-${tool}`, tool, args }, allowed);
  return { recorded, hooks, run };
};

describe('toolbox read tools', () => {
  it('stores a dataset and returns only its id, count, columns and a preview', async () => {
    const { run, recorded, hooks } = setup();

    const output = await run('getShipmentEvents', {});

    expect(output.ok).toBe(true);
    expect(recorded.stored).toEqual(['getShipmentEvents']);
    const view = modelView(output) as { datasetId: string; rowCount: number; preview: unknown[] };
    expect(view.datasetId).toMatch(/^ds_[0-9a-f]{32}$/);
    expect(view.rowCount).toBe(2);
    expect(view.preview).toHaveLength(2);
    expect(hooks.started.map((event) => event.tool)).toEqual(['getShipmentEvents']);
    expect(hooks.finished[0]).toMatchObject({ ok: true, summary: 'Shipment events: 2 rows' });
  });

  it('tells the host how many rows the model got and which columns were cut, not the total twice', async () => {
    const { ports } = createRecordedPorts();
    const hooks = createRecordedHooks();
    const toolbox = createToolbox({
      ports: {
        ...ports,
        datasets: {
          store: async (input) => ({
            ...(await ports.datasets.store(input)),
            rowCount: 21,
            previewPart: 'newest',
            cutColumns: ['note'],
          }),
        },
      },
      hooks,
      signal: new AbortController().signal,
    });

    const output = await toolbox.execute(
      { toolCallId: 'c1', tool: 'getShipmentEvents', args: {} },
      PHASE_TOOLS.gathering,
    );

    expect(modelView(output)).toMatchObject({
      rowCount: 21,
      previewPart: 'newest',
      cutColumns: ['note'],
    });
    expect(hooks.finished[0]).toMatchObject({
      rowCount: 21,
      previewRows: 2,
      cutColumns: ['note'],
      summary: 'Shipment events: 21 rows',
    });
  });

  it('names no cut column when nothing was cut', async () => {
    const { run, hooks } = setup();

    await run('getOrder', {});

    expect(hooks.finished[0]).toMatchObject({ rowCount: 1, previewRows: 1 });
    expect(hooks.finished[0]).not.toHaveProperty('cutColumns');
  });

  it('rejects model-supplied organization or case ids without touching a port', async () => {
    const { run, recorded, hooks } = setup();

    for (const args of [
      { organizationId: 'org_other' },
      { caseId: 'cas_other' },
      { sessionId: 'ses_other' },
    ]) {
      const output = await run('getOrder', args);
      expect(output).toMatchObject({ ok: false, code: 'invalid_input' });
    }
    expect(recorded.stored).toEqual([]);
    expect(hooks.finished.every((event) => !event.ok)).toBe(true);
  });

  it('validates searchPolicy input', async () => {
    const { run } = setup();

    expect(await run('searchPolicy', {})).toMatchObject({ ok: false, code: 'invalid_input' });
    expect(await run('searchPolicy', { query: 'late', caseId: 'x' })).toMatchObject({
      ok: false,
      code: 'invalid_input',
    });
    expect((await run('searchPolicy', { query: 'late delivery' })).ok).toBe(true);
  });
});

describe('toolbox phase enforcement', () => {
  it('refuses UI tools while gathering and read tools while composing', async () => {
    const { run, recorded } = setup();

    expect(await run('publishSurface', { surface: {} }, PHASE_TOOLS.gathering)).toMatchObject({
      ok: false,
      code: 'tool_not_allowed',
    });
    expect(await run('getCase', {}, PHASE_TOOLS.composing)).toMatchObject({
      ok: false,
      code: 'tool_not_allowed',
    });
    expect(recorded.published).toEqual([]);
    expect(recorded.stored).toEqual([]);
  });

  it('obeys a veto from the host hook', async () => {
    const { run, recorded } = setup(() => ({
      allowed: false,
      code: 'tool_not_allowed',
      message: 'Over budget',
    }));

    expect(await run('getCase', {})).toMatchObject({ ok: false, message: 'Over budget' });
    expect(recorded.stored).toEqual([]);
  });
});

describe('toolbox UI tools', () => {
  it('returns the structured issue list for an invalid surface', async () => {
    const { run, hooks } = setup();

    const output = await run('publishSurface', { surface: { nope: true } }, PHASE_TOOLS.composing);

    expect(output).toMatchObject({ ok: false, code: 'surface_invalid' });
    const view = modelView(output) as { issues: { code: string }[] };
    expect(view.issues.length).toBeGreaterThan(0);
    expect(view.issues.length).toBeLessThanOrEqual(20);
    expect(hooks.finished[0]?.summary).toMatch(/^Surface rejected: \d+ issues? \(/);
  });

  it('reports a port failure as tool_error without leaking its message', async () => {
    const recorded = createRecordedPorts();
    const failing = {
      ...recorded.ports,
      caseData: {
        ...recorded.ports.caseData,
        getOrder: () => Promise.reject(new Error('password=hunter2 at db.internal')),
      },
    };
    const hooks = createRecordedHooks();
    const toolbox = createToolbox({ ports: failing, hooks, signal: new AbortController().signal });

    const output = await toolbox.execute(
      { toolCallId: 'c1', tool: 'getOrder', args: {} },
      PHASE_TOOLS.gathering,
    );

    expect(output).toMatchObject({ ok: false, code: 'tool_error', message: 'getOrder failed' });
    expect(JSON.stringify(modelView(output))).not.toContain('hunter2');
    expect(hooks.finished[0]?.cause).toBeInstanceOf(Error);
  });

  it('throws when the run is already aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('stop'));
    const toolbox = createToolbox({
      ports: createRecordedPorts().ports,
      hooks: createRecordedHooks(),
      signal: controller.signal,
    });

    await expect(
      toolbox.execute({ toolCallId: 'c1', tool: 'getCase', args: {} }, PHASE_TOOLS.gathering),
    ).rejects.toThrow('stop');
  });
});
