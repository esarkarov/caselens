import { createFakeRunner } from '@caselens/agent';
import { UsageResponse, newId, type Role, type UsageRow } from '@caselens/contracts';
import { eq, runs, user } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createUsageService } from '../features/usage';
import { MODEL_CALLS_OFF } from '../platform/config';
import { API_PREFIX } from '../platform/http';
import { createAgentBed, type AgentBed } from './agent-support';
import { serve, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';

/** 2^52 + 1: its sum with 7 is exact in micros, but not when added up in units. */
const LARGE_COST = 4_503_599_627_370_497;

const BUDGETS = {
  maxSteps: 1,
  maxToolCalls: 1,
  maxOutputTokens: 1,
  timeoutMs: 1_000,
  repairAttempts: 0,
};

interface Planted {
  readonly by: Role;
  readonly at: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costMicros: number | null;
  /** A real model unless it says otherwise. */
  readonly model?: string;
  readonly attempt?: number;
}

const WINDOW = { from: '2026-03-01', to: '2026-03-04' };

/** Runs of the home organization. Two fall just outside the window. */
const HOME_RUNS: readonly Planted[] = [
  { by: 'tier1', at: '2026-02-28T23:59:59.999Z', inputTokens: 9, outputTokens: 9, costMicros: 9 },
  {
    by: 'tier1',
    at: '2026-03-01T10:00:00.000Z',
    inputTokens: 100,
    outputTokens: 10,
    costMicros: 1_000,
  },
  {
    by: 'tier1',
    at: '2026-03-01T23:59:59.999Z',
    inputTokens: 200,
    outputTokens: 20,
    costMicros: 2_000,
  },
  {
    by: 'tier2',
    at: '2026-03-01T12:00:00.000Z',
    inputTokens: 1_000,
    outputTokens: 100,
    costMicros: 7,
  },
  {
    by: 'tier1',
    at: '2026-03-02T00:00:00.000Z',
    inputTokens: 50,
    outputTokens: 5,
    costMicros: null,
  },
  {
    by: 'manager',
    at: '2026-03-03T08:00:00.000Z',
    inputTokens: 1,
    outputTokens: 1,
    costMicros: LARGE_COST,
  },
  { by: 'tier2', at: '2026-03-03T09:00:00.000Z', inputTokens: 1, outputTokens: 1, costMicros: 7 },
  { by: 'tier2', at: '2026-03-04T00:00:00.000Z', inputTokens: 9, outputTokens: 9, costMicros: 9 },
];

/** Real runs with a recorded cost, unless the sums say otherwise. */
const counted = <T extends object>(sums: T) => ({ runsWithoutCost: 0, testRuns: 0, ...sums });

const queryOf = (query: Readonly<Record<string, string>>) =>
  `${API_PREFIX}/usage?${new URLSearchParams(query).toString()}`;

describe('usage, read', () => {
  let bed: AgentBed;
  let api: Api;
  let foreign: Tenant;
  const names = new Map<string, string>();

  const plant = async (tenant: Tenant, planted: readonly Planted[]) => {
    const { sessionId } = await bed.newCase('HG-1001', tenant);
    await bed.harness.database.db.insert(runs).values(
      planted.map((run) => ({
        id: newId('run'),
        organizationId: tenant.organizationId,
        sessionId,
        startedBy: tenant.users[run.by].id,
        status: 'awaiting_user' as const,
        model: run.model ?? 'anthropic:some-model',
        attempt: run.attempt ?? 1,
        budgets: BUDGETS,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        costMicros: run.costMicros,
        startedAt: new Date(run.at),
      })),
    );
  };

  const nameOf = async (userId: string) => {
    const [row] = await bed.harness.database.db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.id, userId));
    if (!row) throw new Error('No such user');
    return row.name;
  };

  const rowOf = (
    tenant: Tenant,
    by: Role,
    day: string,
    sums: Omit<UsageRow, 'userId' | 'name' | 'day'>,
  ): UsageRow => {
    const userId = tenant.users[by].id;
    return { userId, name: names.get(userId) ?? '', day, ...counted(sums) };
  };

  const read = async (role: Role, query: Readonly<Record<string, string>>, tenant?: Tenant) => {
    const response = await api.get(queryOf(query), await api.cookie(role, tenant));
    expect(response.statusCode, response.body).toBe(200);
    return UsageResponse.parse(response.json());
  };

  const refused = async (role: Role, query: Readonly<Record<string, string>>) => {
    const response = await api.get(queryOf(query), await api.cookie(role));
    expect(response.statusCode, response.body).toBe(400);
    return response.json<{ error: { code: string; issues?: { message: string }[] } }>().error;
  };

  beforeAll(async () => {
    bed = await createAgentBed();
    api = await serve(bed, createFakeRunner());
    foreign = await createTenant(bed.harness);
    for (const tenant of [bed.tenant, foreign]) {
      for (const { id } of Object.values(tenant.users)) names.set(id, await nameOf(id));
    }
    await plant(bed.tenant, HOME_RUNS);
    await plant(foreign, [
      {
        by: 'tier1',
        at: '2026-03-01T10:00:00.000Z',
        inputTokens: 5,
        outputTokens: 5,
        costMicros: 5,
      },
    ]);
  });

  afterAll(async () => {
    await api.close();
    await bed.close();
  });

  describe('readers', () => {
    const everyRow = () => [
      rowOf(bed.tenant, 'tier1', '2026-03-01', {
        runs: 2,
        inputTokens: 300,
        outputTokens: 30,
        costMicros: 3_000,
      }),
      rowOf(bed.tenant, 'tier2', '2026-03-01', {
        runs: 1,
        inputTokens: 1_000,
        outputTokens: 100,
        costMicros: 7,
      }),
      rowOf(bed.tenant, 'tier1', '2026-03-02', {
        runs: 1,
        inputTokens: 50,
        outputTokens: 5,
        costMicros: null,
        runsWithoutCost: 1,
      }),
      rowOf(bed.tenant, 'manager', '2026-03-03', {
        runs: 1,
        inputTokens: 1,
        outputTokens: 1,
        costMicros: LARGE_COST,
      }),
      rowOf(bed.tenant, 'tier2', '2026-03-03', {
        runs: 1,
        inputTokens: 1,
        outputTokens: 1,
        costMicros: 7,
      }),
    ];

    it('gives a manager every member of the organization, by UTC day of the start', async () => {
      expect(await read('manager', WINDOW)).toEqual({
        rows: everyRow(),
        totals: {
          runs: 6,
          inputTokens: 1_352,
          outputTokens: 137,
          costMicros: null,
          runsWithoutCost: 1,
          testRuns: 0,
        },
      });
    });

    it('gives an admin the same rows and totals as a manager', async () => {
      expect(await read('admin', WINDOW)).toEqual(await read('manager', WINDOW));
    });

    it('holds a tier 1 agent to their own runs', async () => {
      expect(await read('tier1', WINDOW)).toEqual({
        rows: everyRow().filter(({ userId }) => userId === bed.tenant.users.tier1.id),
        totals: {
          runs: 3,
          inputTokens: 350,
          outputTokens: 35,
          costMicros: null,
          runsWithoutCost: 1,
          testRuns: 0,
        },
      });
    });

    it('holds a tier 2 agent to their own runs', async () => {
      expect(await read('tier2', WINDOW)).toEqual({
        rows: everyRow().filter(({ userId }) => userId === bed.tenant.users.tier2.id),
        totals: counted({ runs: 2, inputTokens: 1_001, outputTokens: 101, costMicros: 14 }),
      });
    });

    it('answers 401 without a session', async () => {
      const response = await api.get(queryOf(WINDOW));
      expect(response.statusCode).toBe(401);
    });
  });

  describe('organizations', () => {
    it('shows each organization only its own runs', async () => {
      const own = await read('manager', WINDOW);
      const foreignUsers = new Set(Object.values(foreign.users).map(({ id }) => id));
      expect(own.rows.some(({ userId }) => foreignUsers.has(userId))).toBe(false);

      expect(await read('manager', WINDOW, foreign)).toEqual({
        rows: [
          rowOf(foreign, 'tier1', '2026-03-01', {
            runs: 1,
            inputTokens: 5,
            outputTokens: 5,
            costMicros: 5,
          }),
        ],
        totals: counted({ runs: 1, inputTokens: 5, outputTokens: 5, costMicros: 5 }),
      });
    });
  });

  describe('sums', () => {
    it('adds costs exactly, also past the precision of a float in units', async () => {
      expect((await read('manager', { from: '2026-03-03', to: '2026-03-04' })).totals).toEqual({
        runs: 2,
        inputTokens: 2,
        outputTokens: 2,
        costMicros: LARGE_COST + 7,
        runsWithoutCost: 0,
        testRuns: 0,
      });
    });

    it.each<[string, string, Pick<Planted, 'model' | 'attempt' | 'costMicros'>, number, number]>([
      ['a test run', '01', { model: 'fake', costMicros: 0 }, 0, 1],
      ['a test run without a cost yet', '02', { model: 'fake', costMicros: null }, 1, 1],
      ['a real run with a cost of zero', '03', { costMicros: 0 }, 0, 0],
      ['a real run without a cost', '04', { costMicros: null }, 1, 0],
      ['a run with the kill switch on', '05', { model: MODEL_CALLS_OFF, costMicros: 0 }, 0, 0],
      [
        'a test run that was retried, at no cost',
        '06',
        { model: 'fake', attempt: 2, costMicros: 0 },
        0,
        0,
      ],
      [
        'a test run that was retried, with a cost',
        '07',
        { model: 'fake', attempt: 2, costMicros: 4_200 },
        0,
        0,
      ],
      ['a test run from before its cost was zero', '08', { model: 'fake', costMicros: 90 }, 0, 0],
    ])('counts %s', async (_name, day, run, runsWithoutCost, testRuns) => {
      const date = `2026-06-${day}`;
      await plant(bed.tenant, [
        { by: 'tier1', at: `${date}T10:00:00.000Z`, inputTokens: 1, outputTokens: 1, ...run },
      ]);
      const sums = {
        runs: 1,
        inputTokens: 1,
        outputTokens: 1,
        costMicros: run.costMicros,
        runsWithoutCost,
        testRuns,
      };
      const to = `2026-06-${String(Number(day) + 1).padStart(2, '0')}`;
      expect(await read('tier1', { from: date, to })).toEqual({
        rows: [rowOf(bed.tenant, 'tier1', date, sums)],
        totals: sums,
      });
    });

    it('counts test runs, real runs and runs without a cost apart when all are mixed', async () => {
      const mixed = { by: 'tier1', inputTokens: 1, outputTokens: 1 } as const;
      await plant(bed.tenant, [
        { ...mixed, at: '2026-07-01T08:00:00.000Z', model: 'fake', costMicros: 0 },
        { ...mixed, at: '2026-07-01T09:00:00.000Z', model: 'fake', costMicros: 0 },
        { ...mixed, at: '2026-07-01T10:00:00.000Z', costMicros: 500 },
        { ...mixed, by: 'tier2', at: '2026-07-01T11:00:00.000Z', costMicros: null },
        { ...mixed, by: 'tier2', at: '2026-07-02T11:00:00.000Z', model: 'fake', costMicros: 0 },
      ]);
      const { rows, totals } = await read('manager', { from: '2026-07-01', to: '2026-07-03' });
      expect(
        rows.map((row) => [row.runs, row.costMicros, row.runsWithoutCost, row.testRuns]),
      ).toEqual([
        [3, 500, 0, 2],
        [1, null, 1, 0],
        [1, 0, 0, 1],
      ]);
      expect(totals).toMatchObject({ runs: 5, costMicros: null, runsWithoutCost: 1, testRuns: 3 });
    });

    it('answers an empty range with no rows and zero totals', async () => {
      expect(await read('manager', { from: '2025-01-01', to: '2025-01-02' })).toEqual({
        rows: [],
        totals: counted({ runs: 0, inputTokens: 0, outputTokens: 0, costMicros: 0 }),
      });
    });

    it('refuses a sum past the safe integer range instead of rounding it', async () => {
      await plant(bed.tenant, [
        {
          by: 'manager',
          at: '2026-05-01T01:00:00.000Z',
          inputTokens: 1,
          outputTokens: 1,
          costMicros: Number.MAX_SAFE_INTEGER,
        },
        {
          by: 'manager',
          at: '2026-05-01T02:00:00.000Z',
          inputTokens: 1,
          outputTokens: 1,
          costMicros: 1,
        },
      ]);

      const error = await refused('manager', { from: '2026-05-01', to: '2026-05-02' });
      expect(error.code).toBe('validation_failed');
      expect(error.issues?.[0]?.message).toMatch(/choose fewer days/);
    });
  });

  describe('bounds', () => {
    it.each([
      ['no range', {}],
      ['no end', { from: '2026-03-01' }],
      ['an empty range', { from: '2026-03-01', to: '2026-03-01' }],
      ['more than 92 days', { from: '2026-01-01', to: '2026-04-04' }],
      ['a time of day', { from: '2026-03-01T00:00:00Z', to: '2026-03-02' }],
    ])('answers 400 validation_failed for %s', async (_label, query) => {
      expect((await refused('manager', query)).code).toBe('validation_failed');
    });

    it('answers 400 when a tier 1 agent asks for another person', async () => {
      const error = await refused('tier1', {
        ...WINDOW,
        userId: bed.tenant.users.manager.id,
      });
      expect(error.code).toBe('validation_failed');
    });

    it('allows 92 days, from 1 January to 2 April included', async () => {
      const { rows } = await read('manager', { from: '2026-01-01', to: '2026-04-03' });
      expect(rows.map(({ day }) => day)).toEqual([
        '2026-02-28',
        '2026-03-01',
        '2026-03-01',
        '2026-03-02',
        '2026-03-03',
        '2026-03-03',
        '2026-03-04',
      ]);
    });

    it('refuses a range with more rows than the cap instead of cutting it', async () => {
      const principal = bed.principal('manager');
      await expect(
        createUsageService(bed.harness.database.db, { rowsMax: 5 }).read(principal, WINDOW),
      ).resolves.toMatchObject({
        rows: { length: 5 },
      });
      await expect(
        createUsageService(bed.harness.database.db, { rowsMax: 4 }).read(principal, WINDOW),
      ).rejects.toMatchObject({ code: 'validation_failed', statusCode: 400 });
    });
  });
});
