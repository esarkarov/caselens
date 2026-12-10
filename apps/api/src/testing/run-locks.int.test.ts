import { createFakeRunner } from '@caselens/agent';
import { createDatabase, eq, runs } from '@caselens/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createLogger } from '../platform/logging';
import { createAgentRuntime, type AgentRuntime } from '../runtime';
import {
  captureLogs,
  createAgentBed,
  waitFor,
  type AgentBed,
  type RuntimeOptions,
} from './agent-support';
import { isBlocking, pauseAtEvent, question, type Pause } from './api-support';

type Outcome<T> = { ok: true; value: T } | { ok: false; code: string };

function codesOf(error: unknown): string {
  const codes: string[] = [];
  for (let current = error; current instanceof Error; current = current.cause) {
    const { code } = current as { code?: unknown };
    if (typeof code === 'string') codes.push(code);
  }
  return codes.join('/') || String(error);
}

const outcome = <T>(work: Promise<T>): Promise<Outcome<T>> =>
  work.then(
    (value) => ({ ok: true, value }) as const,
    (error: unknown) => ({ ok: false, code: codesOf(error) }) as const,
  );

describe('session lock order', () => {
  let bed: AgentBed;
  const runtimes: AgentRuntime[] = [];

  const runtime = (scenario: 'happy' | 'stall' = 'stall', options: RuntimeOptions = {}) => {
    const created = bed.runtime(createFakeRunner({ scenario }), {
      heartbeatIntervalMs: 60_000,
      ...options,
    });
    runtimes.push(created);
    return created;
  };

  const principal = () => bed.principal('tier2');

  const start = (on: AgentRuntime, sessionId: string) =>
    on.runs.startRun(principal(), { sessionId, ...question(), requestId: 'req-lock' });

  const statusOf = async (runId: string) => {
    const [row] = await bed.harness.database.db
      .select({ status: runs.status })
      .from(runs)
      .where(eq(runs.id, runId));
    return row?.status;
  };

  const reachedPhase = (sessionId: string) =>
    waitFor(async () => (await bed.eventsOf(sessionId)).some((e) => e.type === 'run.phase'));

  const interruptedRun = async (sessionId: string) => {
    const doomed = runtime();
    const handle = await start(doomed, sessionId);
    await reachedPhase(sessionId);
    await doomed.runs.shutdown(5_000);
    return handle.run.id;
  };

  /** Lets `second` run into the transaction held by `pause`, then releases it. */
  async function collide<A, B>(pause: Pause, first: Promise<A>, second: () => Promise<B>) {
    const firstOutcome = outcome(first);
    const pid = await pause.reached;
    const secondOutcome = outcome(second());
    await waitFor(() => isBlocking(bed, pid));
    pause.release();
    return [await firstOutcome, await secondOutcome] as const;
  }

  beforeAll(async () => {
    bed = await createAgentBed();
  });

  afterEach(async () => {
    await Promise.all(runtimes.splice(0).map((created) => created.runs.shutdown(5_000)));
  });

  afterAll(async () => {
    await bed.close();
  });

  it('turns a simultaneous second start into a conflict', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const on = runtime();
    const pause = pauseAtEvent(on, 'run.started');

    const [first, second] = await collide(pause, start(on, sessionId), () => start(on, sessionId));

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, code: 'conflict' });
  });

  it('never deadlocks unforced simultaneous starts', async () => {
    const on = runtime();
    for (let trial = 0; trial < 8; trial += 1) {
      const { sessionId } = await bed.newCase('HG-1001');

      const results = await Promise.all([
        outcome(start(on, sessionId)),
        outcome(start(on, sessionId)),
      ]);

      expect(results.map((r) => (r.ok ? 'started' : r.code)).sort()).toEqual([
        'conflict',
        'started',
      ]);
    }
  });

  it('serialises a retry that is ahead of a start', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const runId = await interruptedRun(sessionId);
    const on = runtime();
    const pause = pauseAtEvent(on, 'run.phase');

    const [retried, started] = await collide(
      pause,
      on.runs.retryRun(principal(), runId, 'req-retry'),
      () => start(on, sessionId),
    );

    expect(retried.ok).toBe(true);
    expect(started).toEqual({ ok: false, code: 'conflict' });
  });

  it('serialises a start that is ahead of a retry', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const runId = await interruptedRun(sessionId);
    const on = runtime();
    const pause = pauseAtEvent(on, 'run.started');

    const [started, retried] = await collide(pause, start(on, sessionId), () =>
      on.runs.retryRun(principal(), runId, 'req-retry'),
    );

    expect(started.ok).toBe(true);
    expect(retried).toEqual({ ok: false, code: 'conflict' });
  });

  it('lets a start follow a cancel by the process that owns the run', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const on = runtime();
    const handle = await start(on, sessionId);
    await reachedPhase(sessionId);
    const pause = pauseAtEvent(on, 'run.cancelled');

    const [cancelled, started] = await collide(
      pause,
      on.runs.cancelRun(principal(), handle.run.id, 'req-cancel'),
      () => start(on, sessionId),
    );

    expect(cancelled).toMatchObject({ ok: true, value: { status: 'cancelled' } });
    expect(started.ok).toBe(true);
  });

  it('lets a start follow a cancel written directly to the database', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const owner = runtime();
    const handle = await start(owner, sessionId);
    await reachedPhase(sessionId);
    const other = runtime();
    const pause = pauseAtEvent(other, 'run.cancelled');

    const [cancelled, started] = await collide(
      pause,
      other.runs.cancelRun(principal(), handle.run.id, 'req-cancel'),
      () => start(other, sessionId),
    );

    expect(cancelled).toMatchObject({ ok: true, value: { status: 'cancelled' } });
    expect(started.ok).toBe(true);
  });

  it('refuses a start that meets a phase change of the active run', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const on = runtime('happy');
    const pause = pauseAtEvent(on, 'run.phase');
    const handle = await start(on, sessionId);

    const [, started] = await collide(pause, pause.reached, () => start(on, sessionId));

    expect(started).toEqual({ ok: false, code: 'conflict' });
    expect((await handle.done).status).toBe('awaiting_user');
  });

  it('lets a start follow the reaper', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const owner = runtime();
    const handle = await start(owner, sessionId);
    await reachedPhase(sessionId);
    const reaper = runtime('stall', { now: () => new Date(Date.now() + 10 * 60_000) });
    const starter = runtime();
    const pause = pauseAtEvent(reaper, 'run.error');
    const scope = { organizationId: bed.tenant.organizationId };

    const [reaped, started] = await collide(pause, reaper.runs.reapStaleRuns(scope), () =>
      start(starter, sessionId),
    );

    expect(reaped).toEqual({ ok: true, value: 1 });
    expect(started.ok).toBe(true);
    expect(await statusOf(handle.run.id)).toBe('interrupted');
  });

  it.each(['publish', 'patch'] as const)(
    'cannot deadlock a surface %s against a transaction that already holds the session',
    async (kind) => {
      const { sessionId } = await bed.newCase('HG-1001');
      const on = runtime('happy');
      await (
        await start(on, sessionId)
      ).done;
      const context = { organizationId: bed.tenant.organizationId, sessionId };
      const current = await on.surfaces.getCurrent(context.organizationId, sessionId);
      if (!current) throw new Error('expected a surface');
      const write = (tx?: Parameters<AgentRuntime['surfaces']['publishSurface']>[2]) =>
        kind === 'publish'
          ? on.surfaces.publishSurface(context, current, tx)
          : on.surfaces.patchSurface(
              context,
              {
                surfaceId: current.surfaceId,
                baseRev: current.rev,
                ops: [{ op: 'setState', path: '/seen', value: true }],
              },
              tx,
            );
      const pause = pauseAtEvent(on, kind === 'publish' ? 'surface.snapshot' : 'surface.patch');

      const [first, second] = await collide(pause, write(), () =>
        bed.harness.database.db.transaction(async (tx) => {
          await on.sessions.lockSession(tx, context.organizationId, sessionId);
          return write(tx);
        }),
      );

      expect(first).toMatchObject({ ok: true, value: { ok: true } });
      expect(second.ok).toBe(true);
    },
  );

  it('refuses to cancel a run that finishes first', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const on = runtime('happy');
    const pause = pauseAtEvent(on, 'run.finished');
    const handle = await start(on, sessionId);
    const pid = await pause.reached;

    const cancel = outcome(on.runs.cancelRun(principal(), handle.run.id, 'req-late'));
    // The cancel has looked the run up and is waiting for the finishing executor.
    await bed.harness.database.ping();
    await new Promise((resolve) => setTimeout(resolve, 100));
    pause.release();

    expect(pid).toBeGreaterThan(0);
    expect(await cancel).toEqual({ ok: false, code: 'conflict' });
    expect((await handle.done).status).toBe('awaiting_user');
  });

  describe('while shutting down', () => {
    it('refuses new starts and retries', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const runId = await interruptedRun(sessionId);
      const on = runtime();
      await on.runs.shutdown(1_000);

      await expect(start(on, sessionId)).rejects.toMatchObject({ statusCode: 503 });
      await expect(on.runs.retryRun(principal(), runId, 'r')).rejects.toMatchObject({
        statusCode: 503,
      });
    });

    it('waits for a start that is in flight and interrupts its run', async () => {
      const { sessionId } = await bed.newCase('HG-1001');
      const on = runtime();
      const pause = pauseAtEvent(on, 'run.started');
      const starting = start(on, sessionId);
      await pause.reached;
      let stopped = false;
      const stopping = on.runs.shutdown(10_000).then(() => {
        stopped = true;
      });
      await bed.harness.database.ping();
      const stoppedWhileInFlight = stopped;

      pause.release();
      const handle = await starting;
      await stopping;

      expect(stoppedWhileInFlight).toBe(false);
      expect(await statusOf(handle.run.id)).toBe('interrupted');
      expect(on.runs.activeRunCount()).toBe(0);
    });
  });

  it('logs a run that cannot settle instead of leaving an unhandled rejection', async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const logs = captureLogs();
    const database = createDatabase(bed.harness.appUrl, { maxConnections: 4 });
    const doomed = createAgentRuntime({
      db: database.db,
      logger: createLogger({ log: { level: 'error' } }, logs.stream),
      runner: createFakeRunner({ scenario: 'stall' }),
      members: bed.harness.auth.port,
      heartbeatIntervalMs: 60_000,
      staleAfterMs: 120_000,
    });
    const handle = await start(doomed, sessionId);
    await reachedPhase(sessionId);

    await database.close();
    await doomed.runs.shutdown(5_000);

    await waitFor(() => logs.lines.some((line) => line.msg === 'run did not settle cleanly'));
    await runtime().runs.cancelRun(principal(), handle.run.id, 'req-cleanup');
  });
});
