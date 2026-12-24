import {
  createFakeRunner,
  createToolbox,
  type AgentRunner,
  type ToolOutput,
} from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import {
  LogResponse,
  SCHEMA_VERSION,
  UI_TOOLS,
  type RunStatus,
  type SurfaceOrigin,
} from '@caselens/contracts';
import { and, eq, events, sql, surfaces } from '@caselens/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { MODEL_OFF_RUNNER } from '../runtime';
import { createAgentBed, type AgentBed } from './agent-support';
import { question, serve, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';
import { openStream } from './sse-client';

const REFUSAL = {
  path: '/baseRev',
  code: 'not_patchable',
  message: 'This view cannot be patched. Publish a complete view instead.',
};

const complete = (text: string, state: Record<string, unknown> = {}) => ({
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: catalog.version,
  surfaceId: 'case-view',
  rev: 0,
  root: 'title',
  elements: { title: { id: 'title', type: 'Heading', props: { text } } },
  state,
});

interface Tools {
  current(): Promise<{ surfaceId: string; rev: number }>;
  patch(baseRev?: number): Promise<ToolOutput>;
  publish(surface: unknown): Promise<ToolOutput>;
}

/** A runner that does nothing while gathering and analyzing, and `compose` once while composing. */
function scripted(compose: (tools: Tools) => Promise<void>): AgentRunner {
  return {
    model: 'scripted',
    createSession: ({ ports, hooks, signal }) => {
      const toolbox = createToolbox({ ports, hooks, signal });
      let calls = 0;
      let composed = false;
      const call = (tool: 'patchSurface' | 'publishSurface', args: unknown) => {
        calls += 1;
        return toolbox.execute({ toolCallId: `c${String(calls)}`, tool, args }, UI_TOOLS);
      };
      const tools: Tools = {
        async current() {
          const current = await ports.surface.getCurrent();
          if (!current) throw new Error('expected a stored view');
          return current;
        },
        async patch(baseRev) {
          const { surfaceId, rev } = await tools.current();
          return call('patchSurface', {
            patch: {
              surfaceId,
              baseRev: baseRev ?? rev,
              ops: [{ op: 'setState', path: '/patchedByAgent', value: true }],
            },
          });
        },
        publish: (surface) => call('publishSurface', { surface }),
      };
      return {
        async runPhase(request) {
          if (request.phase === 'composing' && !composed) {
            composed = true;
            await compose(tools);
          }
          return { stop: 'done' };
        },
      };
    },
  };
}

describe('the origin of a case view', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  let reader: Api;
  let origin: string;

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
    reader = await serve(bed, createFakeRunner());
    origin = await reader.listen();
  });

  afterAll(async () => {
    await reader.close();
    await bed.close();
  });

  afterEach(async () => {
    await bed.setSettings({});
  });

  const runWith = async (
    runner: AgentRunner,
    sessionId: string,
    options: { modelCallsOff?: boolean } = {},
  ) => {
    const handle = await bed.runtime(runner, options).runs.startRun(bed.principal('tier2'), {
      sessionId,
      ...question(),
      requestId: 'req-origin',
    });
    return handle.done;
  };

  const modelOff = (sessionId: string) =>
    runWith(MODEL_OFF_RUNNER, sessionId, { modelCallsOff: true });
  const happy = (sessionId: string) => runWith(createFakeRunner(), sessionId);
  const viewFailed = async (sessionId: string) => {
    await bed.setSettings({ repairAttempts: 0 });
    const summary = await runWith(
      createFakeRunner({ scenario: 'repair', stepDelayMs: 1 }),
      sessionId,
    );
    await bed.setSettings({});
    return summary;
  };

  /** What the snapshot, the live stream and the log say of the view on screen. */
  const readOrigins = async (sessionId: string, tenant: Tenant = bed.tenant) => {
    const cookie = await reader.cookie('tier2', tenant);
    const snapshot = await reader.snapshot(sessionId, cookie);
    const log = LogResponse.parse(
      (await reader.get(`/api/v1/sessions/${sessionId}/log?limit=200`, cookie)).json(),
    );
    const stream = await openStream(`${origin}/api/v1/sessions/${sessionId}/events?after=0`, {
      cookie,
    });
    await stream.untilEnd();
    const lastOrigin = (list: readonly { event: { type: string; payload: unknown } }[]) => {
      const last = list.filter(({ event }) => event.type === 'surface.snapshot').at(-1);
      return (last?.event.payload as { origin?: SurfaceOrigin } | undefined)?.origin;
    };
    return {
      snapshot: snapshot.surfaceOrigin,
      log: lastOrigin(log.entries),
      live: lastOrigin(stream.events()),
    };
  };

  const storedSnapshots = async (sessionId: string) =>
    (await bed.eventsOf(sessionId)).filter((event) => event.type === 'surface.snapshot');

  const storedView = async (sessionId: string) => {
    const [row] = await bed.harness.database.db
      .select()
      .from(surfaces)
      .where(eq(surfaces.sessionId, sessionId));
    return row;
  };

  const whereSnapshots = (sessionId: string) =>
    and(eq(events.sessionId, sessionId), eq(events.type, 'surface.snapshot'));

  /** As if the snapshots had been written before the origin existed. */
  const forgetOrigins = (sessionId: string) =>
    bed.harness.database.db
      .update(events)
      .set({ payload: sql`${events.payload} - 'origin'` })
      .where(whereSnapshots(sessionId));

  describe('each origin, live, in the snapshot and in the replay', () => {
    it.each<[SurfaceOrigin, (sessionId: string) => Promise<unknown>]>([
      ['agent', (sessionId) => happy(sessionId)],
      ['template_model_off', (sessionId) => modelOff(sessionId)],
      ['template_view_failed', (sessionId) => viewFailed(sessionId)],
    ])('agrees on %s', async (expected, run) => {
      const { sessionId } = await bed.newCase('HG-1001');
      await run(sessionId);

      expect(await readOrigins(sessionId)).toEqual({
        snapshot: expected,
        log: expected,
        live: expected,
      });
    });

    it('says null when there is no view', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      expect((await reader.snapshot(sessionId, await reader.cookie('tier2'))).surfaceOrigin).toBe(
        null,
      );
    });

    it('stores the origin of the template with its event, in the transaction that ends the run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const summary = await modelOff(sessionId);
      const stored = await bed.eventsOf(sessionId);
      const snapshot = stored.find((event) => event.type === 'surface.snapshot');
      const finished = stored.find((event) => event.type === 'run.finished');

      expect(snapshot?.payload.origin).toBe('template_model_off');
      expect(snapshot?.runId).toBe(summary.id);
      expect(snapshot && finished && snapshot.seq < finished.seq).toBe(true);
    });

    it('is not readable from another organization', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);
      const cookie = await reader.cookie('tier2', foreign);

      expect((await reader.get(`/api/v1/sessions/${sessionId}/snapshot`, cookie)).statusCode).toBe(
        404,
      );
      expect((await reader.get(`/api/v1/sessions/${sessionId}/log`, cookie)).statusCode).toBe(404);
    });
  });

  describe('a snapshot stored without its origin', () => {
    it.each<[SurfaceOrigin, (sessionId: string) => Promise<unknown>]>([
      ['agent', (sessionId) => happy(sessionId)],
      ['template_model_off', (sessionId) => modelOff(sessionId)],
      ['template_view_failed', (sessionId) => viewFailed(sessionId)],
    ])('is derived as %s everywhere', async (expected, run) => {
      const { sessionId } = await bed.newCase('HG-1001');
      await run(sessionId);
      await forgetOrigins(sessionId);
      expect(
        (await storedSnapshots(sessionId)).every((event) => !('origin' in event.payload)),
      ).toBe(true);

      expect(await readOrigins(sessionId)).toEqual({
        snapshot: expected,
        log: expected,
        live: expected,
      });
    });

    it('claims nothing without a run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const published = await reader.runtime.surfaces.publishSurface(
        { organizationId: bed.tenant.organizationId, sessionId },
        complete('Without a run'),
        'agent',
      );
      expect(published.ok).toBe(true);
      await forgetOrigins(sessionId);

      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'unknown',
        log: 'unknown',
        live: 'unknown',
      });
    });

    it('keeps a stored origin over what the run would say', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await happy(sessionId);
      await bed.harness.database.db
        .update(events)
        .set({ payload: sql`jsonb_set(${events.payload}, '{origin}', '"unknown"')` })
        .where(whereSnapshots(sessionId));

      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'unknown',
        log: 'unknown',
        live: 'unknown',
      });
    });
  });

  it('is set by the server, whatever the model puts in its view', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const outputs: ToolOutput[] = [];
    const summary = await runWith(
      scripted(async (tools) => {
        outputs.push(
          await tools.publish({ ...complete('Smuggled'), origin: 'template_model_off' }),
          await tools.publish(complete('Claimed', { origin: 'template_model_off' })),
        );
      }),
      sessionId,
    );

    expect(outputs[0]).toMatchObject({ ok: false, code: 'surface_invalid' });
    expect(outputs[1]).toMatchObject({ ok: true });
    expect(summary.status).toBe('awaiting_user');
    expect((await storedSnapshots(sessionId)).map((event) => event.payload.origin)).toEqual([
      'agent',
    ]);
    expect(await readOrigins(sessionId)).toEqual({
      snapshot: 'agent',
      log: 'agent',
      live: 'agent',
    });
  });

  describe('an agent patch on a CaseLens template (B78)', () => {
    const templates: [SurfaceOrigin, (sessionId: string) => Promise<unknown>][] = [
      ['template_model_off', (sessionId) => modelOff(sessionId)],
      ['template_view_failed', (sessionId) => viewFailed(sessionId)],
    ];

    it.each(templates)(
      'is refused on %s, writes nothing, and a complete view then replaces it',
      async (template, makeTemplate) => {
        const { sessionId } = await bed.newCase('HG-1001');
        await makeTemplate(sessionId);
        expect((await readOrigins(sessionId)).snapshot).toBe(template);
        const view = await storedView(sessionId);
        const before = await bed.eventsOf(sessionId);
        let refused: ToolOutput | undefined;
        let afterRefusal: Awaited<ReturnType<AgentBed['eventsOf']>> = [];
        let viewAfterRefusal: Awaited<ReturnType<typeof storedView>>;

        const summary = await runWith(
          scripted(async (tools) => {
            refused = await tools.patch();
            afterRefusal = await bed.eventsOf(sessionId);
            viewAfterRefusal = await storedView(sessionId);
            await tools.publish(complete('Composed by the agent'));
          }),
          sessionId,
        );

        expect(refused).toMatchObject({ ok: false, code: 'surface_invalid', issues: [REFUSAL] });
        expect(viewAfterRefusal).toEqual(view);
        const added = afterRefusal.slice(before.length);
        expect(added.filter((event) => event.type.startsWith('surface.'))).toEqual([]);
        expect(
          added.filter((event) => event.type === 'run.phase').map((e) => e.payload.phase),
        ).toEqual(['gathering', 'analyzing', 'composing']);
        expect(added.at(-1)).toMatchObject({
          type: 'tool.finished',
          payload: { tool: 'patchSurface', ok: false },
        });

        expect(summary).toMatchObject({ status: 'awaiting_user', errorCode: null });
        expect((await storedView(sessionId))?.document.elements.title).toBeDefined();
        expect(await readOrigins(sessionId)).toEqual({
          snapshot: 'agent',
          log: 'agent',
          live: 'agent',
        });
      },
    );

    it('is refused on an old template known only through its run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);
      await forgetOrigins(sessionId);
      const view = await storedView(sessionId);
      let refused: ToolOutput | undefined;

      await runWith(
        scripted(async (tools) => {
          refused = await tools.patch();
        }),
        sessionId,
      );

      expect(refused).toMatchObject({ issues: [REFUSAL] });
      expect((await bed.eventsOf(sessionId)).some((event) => event.type === 'surface.patch')).toBe(
        false,
      );
      expect(view?.rev).toBe(0);
    });

    it('gives the refusal, not the revision, for a wrong baseRev on a template', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);
      let refused: ToolOutput | undefined;

      await runWith(
        scripted(async (tools) => {
          refused = await tools.patch(99);
        }),
        sessionId,
      );

      expect(refused).toMatchObject({ issues: [REFUSAL] });
      expect(JSON.stringify(refused)).not.toMatch(/rev 0|rev_mismatch/);
    });

    it('costs no repair attempt: with none allowed, a complete view after it still ends the run for review', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);
      await bed.setSettings({ repairAttempts: 0 });

      const summary = await runWith(
        scripted(async (tools) => {
          await tools.patch();
          await tools.publish(complete('Composed by the agent'));
        }),
        sessionId,
      );

      expect(summary).toMatchObject({ status: 'awaiting_user', errorCode: null });
      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'agent',
        log: 'agent',
        live: 'agent',
      });
    });

    it('ends a run that then publishes nothing as any run without a view ends', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);

      const summary = await runWith(
        scripted(async (tools) => {
          await tools.patch();
        }),
        sessionId,
      );

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'template_view_failed',
        log: 'template_view_failed',
        live: 'template_view_failed',
      });
      expect(
        (await bed.eventsOf(sessionId)).filter((event) => event.type === 'run.finished'),
      ).toHaveLength(1);
    });

    it('leaves an agent that only keeps patching to the limits of the run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await modelOff(sessionId);
      await bed.setSettings({ runMaxToolCalls: 4 });
      const view = await storedView(sessionId);
      const outputs: ToolOutput[] = [];

      const summary = await runWith(
        scripted(async (tools) => {
          for (let attempt = 0; attempt < 50; attempt += 1) {
            const output = await tools.patch();
            outputs.push(output);
            if (!output.ok && output.code === 'tool_not_allowed') return;
          }
        }),
        sessionId,
      );

      expect(summary).toMatchObject({ status: 'failed', errorCode: 'budget_exceeded' });
      expect(outputs).toHaveLength(5);
      expect(
        outputs
          .slice(0, 4)
          .every((output) => !output.ok && output.issues?.[0]?.code === 'not_patchable'),
      ).toBe(true);
      expect(await storedView(sessionId)).toEqual(view);
      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'template_model_off',
        log: 'template_model_off',
        live: 'template_model_off',
      });
    });
  });

  describe('an agent patch on a view that is not a template', () => {
    const patchOnce = async (
      sessionId: string,
    ): Promise<{ output?: ToolOutput; status: RunStatus }> => {
      let output: ToolOutput | undefined;
      const summary = await runWith(
        scripted(async (tools) => {
          output = await tools.patch();
        }),
        sessionId,
      );
      return { ...(output ? { output } : {}), status: summary.status };
    };

    it('still applies on an agent view, which stays the agent view', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await happy(sessionId);

      const { output, status } = await patchOnce(sessionId);

      expect(output).toMatchObject({ ok: true, data: { rev: 1 } });
      expect(status).toBe('awaiting_user');
      expect((await storedView(sessionId))?.rev).toBe(1);
      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'agent',
        log: 'agent',
        live: 'agent',
      });
    });

    it('still applies on a view of unknown author, which stays unknown', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await reader.runtime.surfaces.publishSurface(
        { organizationId: bed.tenant.organizationId, sessionId },
        complete('Of unknown author'),
        'unknown',
      );

      const { output, status } = await patchOnce(sessionId);

      expect(output).toMatchObject({ ok: true, data: { rev: 1 } });
      expect(status).toBe('awaiting_user');
      expect(await readOrigins(sessionId)).toEqual({
        snapshot: 'unknown',
        log: 'unknown',
        live: 'unknown',
      });
    });

    it('fails the run as before when no repair is allowed and the baseRev is wrong', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      await happy(sessionId);
      await bed.setSettings({ repairAttempts: 0 });
      let output: ToolOutput | undefined;

      const summary = await runWith(
        scripted(async (tools) => {
          output = await tools.patch(99);
        }),
        sessionId,
      );

      expect(output).toMatchObject({ ok: false, issues: [{ code: 'rev_mismatch' }] });
      expect(summary).toMatchObject({ status: 'failed', errorCode: 'surface_invalid' });
    });
  });
});
