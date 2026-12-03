import { createFakeRunner } from '@caselens/agent';
import { newId } from '@caselens/contracts';
import { auditLog, eq, events, runs } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createRunsService } from '../features/runs';
import { createLogger } from '../platform/logging';
import { captureLogs, createAgentBed, type AgentBed } from './agent-support';
import { createTenant, type Tenant } from './integration';

// Other suites share this database. A clock in the past keeps an unscoped sweep away from
// their runs: only the heartbeats planted here are older than its cutoff.
const LONG_AGO = new Date('2000-01-01T00:00:00Z');
const THE_DAY_AFTER = new Date('2000-01-02T00:00:00Z');

describe('stale-run sweep across organizations (ADR 0007 amendment)', () => {
  let bed: AgentBed;
  let neighbour: Tenant;

  const plant = async (tenant: Tenant, heartbeatAt: Date) => {
    const { sessionId } = await bed.newCase('HG-1001', tenant);
    const runId = newId('run');
    await bed.harness.database.db.insert(runs).values({
      id: runId,
      organizationId: tenant.organizationId,
      sessionId,
      startedBy: tenant.users.tier2.id,
      status: 'gathering',
      phase: 'gathering',
      model: 'fake',
      budgets: {
        maxSteps: 1,
        maxToolCalls: 1,
        maxOutputTokens: 1,
        timeoutMs: 1_000,
        repairAttempts: 0,
      },
      heartbeatAt,
    });
    return { runId, sessionId, organizationId: tenant.organizationId };
  };

  const reaper = () => bed.runtime(createFakeRunner(), { now: () => THE_DAY_AFTER });

  const statusOf = async (runId: string, sessionId: string) =>
    (await bed.rowsOf(runId, sessionId)).run?.status;

  const writtenTo = async (sessionId: string) => {
    const { db } = bed.harness.database;
    const logged = await db.select().from(events).where(eq(events.sessionId, sessionId));
    const audited = await db.select().from(auditLog).where(eq(auditLog.sessionId, sessionId));
    return {
      events: logged.map((row) => [row.type, row.organizationId]),
      audit: audited.map((row) => [row.type, row.organizationId]),
    };
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    neighbour = await createTenant(bed.harness);
  });

  afterAll(async () => {
    await bed.close();
  });

  it('leaves other organizations alone when it is scoped to one', async () => {
    const own = await plant(bed.tenant, LONG_AGO);
    const other = await plant(neighbour, LONG_AGO);

    await reaper().runs.reapStaleRuns({ organizationId: bed.tenant.organizationId });

    expect(await statusOf(own.runId, own.sessionId)).toBe('interrupted');
    expect(await statusOf(other.runId, other.sessionId)).toBe('gathering');
    expect(await writtenTo(other.sessionId)).toEqual({ events: [], audit: [] });
  });

  it('reaches every organization unscoped, writing each run into its own', async () => {
    const stale = [await plant(bed.tenant, LONG_AGO), await plant(neighbour, LONG_AGO)];
    const fresh = await plant(neighbour, new Date());

    await reaper().runs.reapStaleRuns();

    for (const planted of stale) {
      expect(await statusOf(planted.runId, planted.sessionId)).toBe('interrupted');
      expect(await writtenTo(planted.sessionId)).toEqual({
        events: [['run.error', planted.organizationId]],
        audit: [['run.ended', planted.organizationId]],
      });
    }
    expect(await statusOf(fresh.runId, fresh.sessionId)).toBe('gathering');
    expect(await writtenTo(fresh.sessionId)).toEqual({ events: [], audit: [] });
  });

  it('keeps sweeping after one run fails, and logs it without the query parameters', async () => {
    const broken = await plant(neighbour, LONG_AGO);
    const healthy = await plant(bed.tenant, new Date(LONG_AGO.getTime() + 1_000));
    const runtime = reaper();
    const logs = captureLogs();
    const sweeper = createRunsService(bed.harness.database.db, {
      ...runtime,
      runner: createFakeRunner(),
      logger: createLogger({ log: { level: 'info' } }, logs.stream),
      events: {
        appendServerEvent: (tx, event) =>
          event.sessionId === broken.sessionId
            ? Promise.reject(
                new Error('Failed query: insert, params: customer text', {
                  cause: Object.assign(new Error('could not write'), { code: 'XX000' }),
                }),
              )
            : runtime.events.appendServerEvent(tx, event),
      },
      heartbeatIntervalMs: 200,
      staleAfterMs: 30_000,
      now: () => THE_DAY_AFTER,
    });

    await expect(sweeper.reapStaleRuns()).resolves.toBe(1);

    expect(await statusOf(healthy.runId, healthy.sessionId)).toBe('interrupted');
    expect(await statusOf(broken.runId, broken.sessionId)).toBe('gathering');
    expect(await writtenTo(broken.sessionId)).toEqual({ events: [], audit: [] });
    const failure = logs.lines.find((line) => line.msg === 'stale run could not be reaped');
    expect(failure).toMatchObject({
      runId: broken.runId,
      organizationId: broken.organizationId,
      errorCode: 'XX000',
    });
    expect(JSON.stringify(logs.lines)).not.toContain('customer text');

    await reaper().runs.reapStaleRuns({ organizationId: broken.organizationId });
    expect(await statusOf(broken.runId, broken.sessionId)).toBe('interrupted');
  });
});
