import { createFakeRunner, type AgentRunner, type AgentSessionInput } from '@caselens/agent';
import { catalog } from '@caselens/catalog';
import { SCHEMA_VERSION, type AgentPhase } from '@caselens/contracts';
import { eq, runs } from '@caselens/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { AgentRuntime } from '../runtime';
import {
  captureLogs,
  createAgentBed,
  waitFor,
  type AgentBed,
  type LogCapture,
  type RuntimeOptions,
} from './agent-support';
import { question } from './api-support';
import { createTenant } from './integration';

const DROPPED = 'late write dropped: this executor no longer holds the run';
const NEVER_BEATS = 3_600_000;

const surface = {
  schemaVersion: SCHEMA_VERSION,
  catalogVersion: catalog.version,
  surfaceId: 'case-view',
  rev: 0,
  root: 'title',
  elements: { title: { id: 'title', type: 'Heading', props: { text: 'Late view' } } },
  state: {},
};

type Write = (input: AgentSessionInput) => Promise<unknown>;

const LATE_WRITES: Readonly<Record<string, Write>> = {
  'tool start': (input) =>
    input.hooks.onToolStarted({ toolCallId: 'late', tool: 'getCase', args: {} }),
  'tool result': (input) =>
    input.hooks.onToolFinished({
      toolCallId: 'late',
      tool: 'getCase',
      ok: true,
      summary: 'late',
      durationMs: 1,
    }),
  text: (input) => input.hooks.onText('late text'),
  dataset: (input) =>
    input.ports.datasets.store({
      toolName: 'getCase',
      columns: [{ key: 'k', label: 'K' }],
      rows: [{ k: 'v' }],
    }),
  'surface publish': (input) => input.ports.surface.publish(surface),
  'surface patch': async (input) => {
    const current = await input.ports.surface.getCurrent();
    return input.ports.surface.patch({
      surfaceId: 'case-view',
      baseRev: current?.rev ?? 0,
      ops: [{ op: 'setState', path: '/late', value: true }],
    });
  },
};

interface Stuck {
  readonly runner: AgentRunner;
  /** The first session, once it is stuck. */
  readonly stuck: Promise<AgentSessionInput>;
  release(): void;
}

/**
 * A runner whose first session gets stuck in `phase` without watching its abort signal: alive,
 * silent and unaware. Once released it performs `act`. Later sessions just wait to be stopped.
 */
function stuckRunner(
  act: Write = () => Promise.resolve(),
  options: { readonly phase?: AgentPhase; readonly before?: Write } = {},
): Stuck {
  const { phase = 'gathering', before } = options;
  const stuck = Promise.withResolvers<AgentSessionInput>();
  const gate = Promise.withResolvers<undefined>();
  let sessions = 0;
  return {
    stuck: stuck.promise,
    release: () => {
      gate.resolve(undefined);
    },
    runner: {
      model: 'stuck',
      createSession(input) {
        sessions += 1;
        const first = sessions === 1;
        return {
          async runPhase(request) {
            if (!first) {
              return new Promise((_resolve, reject) => {
                input.signal.addEventListener('abort', () => {
                  reject(new Error('stopped'));
                });
              });
            }
            if (request.phase !== phase) return { stop: 'done' };
            await before?.(input);
            stuck.resolve(input);
            await gate.promise;
            await act(input);
            return { stop: 'done' };
          },
        };
      },
    },
  };
}

describe('executor fencing', () => {
  let bed: AgentBed;
  const runtimes: AgentRuntime[] = [];
  const gates: Stuck[] = [];

  const runtime = (runner: AgentRunner, options: RuntimeOptions = {}, logs?: LogCapture) => {
    const created = bed.runtime(runner, { heartbeatIntervalMs: NEVER_BEATS, ...options }, logs);
    runtimes.push(created);
    return created;
  };

  const principal = () => bed.principal('tier2');

  const stuck = (...args: Parameters<typeof stuckRunner>) => {
    const created = stuckRunner(...args);
    gates.push(created);
    return created;
  };

  const start = (on: AgentRuntime, sessionId: string) =>
    on.runs.startRun(principal(), { sessionId, ...question(), requestId: 'req-fence' });

  const runRow = async (runId: string) => {
    const [row] = await bed.harness.database.db.select().from(runs).where(eq(runs.id, runId));
    if (!row) throw new Error('missing run');
    return row;
  };

  /** Another process, whose reaper believes every heartbeat in this tenant is stale. */
  const elsewhere = () =>
    runtime(createFakeRunner({ scenario: 'stall' }), {
      now: () => new Date(Date.now() + 10 * 60_000),
    });

  const reap = (on: AgentRuntime) =>
    on.runs.reapStaleRuns({ organizationId: bed.tenant.organizationId });

  const TAKEOVERS = {
    reaped: async (runId: string) => {
      expect(await reap(elsewhere())).toBe(1);
      return runId;
    },
    'reaped and retried': async (runId: string) => {
      const other = elsewhere();
      expect(await reap(other)).toBe(1);
      await other.runs.retryRun(principal(), runId, 'req-takeover');
      return runId;
    },
  };

  async function written(runId: string, sessionId: string) {
    const rows = await bed.rowsOf(runId, sessionId);
    return {
      events: (await bed.eventsOf(sessionId)).map((event) => event.type),
      status: rows.run?.status,
      phase: rows.run?.phase,
      datasets: rows.datasets.length,
      toolExecutions: rows.toolExecutions.length,
      messages: rows.messages.length,
      surfaceRev: rows.surface?.rev,
      surface: rows.surface?.document,
    };
  }

  beforeAll(async () => {
    bed = await createAgentBed();
  });

  afterEach(async () => {
    for (const gate of gates.splice(0)) gate.release();
    await Promise.all(runtimes.splice(0).map((created) => created.runs.shutdown(5_000)));
  });

  afterAll(async () => {
    await bed.close();
  });

  const cases = Object.keys(LATE_WRITES).flatMap((write) =>
    (Object.keys(TAKEOVERS) as (keyof typeof TAKEOVERS)[]).map((how) => [write, how] as const),
  );

  it.each(cases)('drops a late %s after the run was %s', async (name, how) => {
    const { sessionId } = await bed.newCase('HG-1001');
    await (
      await start(runtime(createFakeRunner()), sessionId)
    ).done;
    const write = LATE_WRITES[name] as Write;
    const outcomes: string[] = [];
    const twice: Write = async (input) => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        outcomes.push(
          await write(input).then(
            () => 'written',
            () => 'refused',
          ),
        );
      }
    };
    const logs = captureLogs();
    const stale = stuck(twice);
    const owner = runtime(stale.runner, {}, logs);
    const handle = await start(owner, sessionId);
    const input = await stale.stuck;
    await TAKEOVERS[how](handle.run.id);
    const before = await written(handle.run.id, sessionId);

    stale.release();
    await handle.done;

    expect(await written(handle.run.id, sessionId)).toEqual(before);
    expect(outcomes).toEqual(['refused', 'refused']);
    expect(logs.lines.filter((line) => line.msg === DROPPED)).toHaveLength(1);
    expect(input.signal.aborted).toBe(true);
    expect(owner.runs.activeRunCount()).toBe(0);
  });

  it('lets a sweep narrowed to one organization leave the others alone', async () => {
    const other = await createTenant(bed.harness);
    const { sessionId } = await bed.newCase('HG-1001', other);
    const owner = runtime(createFakeRunner({ scenario: 'stall' }));
    const handle = await owner.runs.startRun(bed.principal('tier2', other), {
      sessionId,
      ...question(),
      requestId: 'req-scope',
    });

    expect(await reap(elsewhere())).toBe(0);

    expect((await runRow(handle.run.id)).status).not.toBe('interrupted');
  });

  it('drops a late text after another process cancelled the run', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const logs = captureLogs();
    const stale = stuck(LATE_WRITES.text);
    const handle = await start(runtime(stale.runner, {}, logs), sessionId);
    await stale.stuck;
    await elsewhere().runs.cancelRun(principal(), handle.run.id, 'req-cancel');
    const before = await written(handle.run.id, sessionId);

    stale.release();
    await handle.done;

    expect(await written(handle.run.id, sessionId)).toEqual(before);
    expect(before.status).toBe('cancelled');
    expect(logs.lines.filter((line) => line.msg === DROPPED)).toHaveLength(1);
  });

  it('drops the phase change of a superseded attempt', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const stale = stuck();
    const handle = await start(runtime(stale.runner), sessionId);
    await stale.stuck;
    await TAKEOVERS['reaped and retried'](handle.run.id);
    const before = await written(handle.run.id, sessionId);

    stale.release();
    await handle.done;

    expect(await written(handle.run.id, sessionId)).toEqual(before);
    expect(before).toMatchObject({ status: 'gathering', phase: 'gathering' });
    expect((await runRow(handle.run.id)).attempt).toBe(2);
  });

  it('drops the finish of a superseded attempt', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const stale = stuck(undefined, {
      phase: 'composing',
      before: (input) => input.ports.surface.publish(surface),
    });
    const handle = await start(runtime(stale.runner), sessionId);
    await stale.stuck;
    await TAKEOVERS['reaped and retried'](handle.run.id);
    const before = await written(handle.run.id, sessionId);

    stale.release();
    await handle.done;

    expect(await written(handle.run.id, sessionId)).toEqual(before);
    expect(before.status).toBe('gathering');
  });

  it('lets a superseded heartbeat neither refresh the run nor keep its executor going', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const logs = captureLogs();
    const stale = stuck();
    const handle = await start(
      runtime(stale.runner, { heartbeatIntervalMs: 150 }, logs),
      sessionId,
    );
    const input = await stale.stuck;
    await TAKEOVERS['reaped and retried'](handle.run.id);
    const { heartbeatAt } = await runRow(handle.run.id);

    await waitFor(() => input.signal.aborted, 5_000, 10);
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect((await runRow(handle.run.id)).heartbeatAt).toEqual(heartbeatAt);
    expect(logs.lines.filter((line) => line.msg === DROPPED)).toHaveLength(1);
  });

  describe('in the process whose reaper overtakes the run', () => {
    let offset = 0;
    const clock = () => new Date(Date.now() + offset);

    afterEach(() => {
      offset = 0;
    });

    it('aborts the executor at once, without waiting for it to write', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const stale = stuck();
      const owner = runtime(stale.runner, { now: clock });
      const handle = await start(owner, sessionId);
      const input = await stale.stuck;
      expect(input.signal.aborted).toBe(false);

      offset = 10 * 60_000;
      expect(await reap(owner)).toBe(1);

      expect(input.signal.aborted).toBe(true);
      expect(owner.runs.activeRunCount()).toBe(0);
      stale.release();
      expect((await handle.done).status).toBe('interrupted');
    });

    it('keeps the executor of the retry registered when the old one finally returns', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const stale = stuck();
      const owner = runtime(stale.runner, { now: clock });
      const handle = await start(owner, sessionId);
      await stale.stuck;
      offset = 10 * 60_000;
      await reap(owner);
      offset = 0;
      const retried = await owner.runs.retryRun(principal(), handle.run.id, 'req-retry');

      stale.release();
      await handle.done;

      expect(owner.runs.activeRunCount()).toBe(1);
      await owner.runs.cancelRun(principal(), handle.run.id, 'req-cancel');
      expect((await retried.done).status).toBe('cancelled');
    });
  });

  it.each(Object.keys(TAKEOVERS) as (keyof typeof TAKEOVERS)[])(
    'cancels through the database once the run was %s elsewhere',
    async (how) => {
      const { sessionId } = await bed.newCase('HG-1001');
      const stale = stuck();
      const owner = runtime(stale.runner);
      const handle = await start(owner, sessionId);
      await stale.stuck;
      await TAKEOVERS[how](handle.run.id);
      let cancelled: string | undefined;

      const cancelling = owner.runs
        .cancelRun(principal(), handle.run.id, 'req-cancel')
        .then((run) => (cancelled = run.status));
      await waitFor(() => cancelled !== undefined, 5_000, 10);

      await cancelling;
      expect(cancelled).toBe('cancelled');
    },
  );
});
