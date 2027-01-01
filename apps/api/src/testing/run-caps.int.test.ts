import {
  createFakeRunner,
  createSdkRunner,
  estimateCostMicros,
  scriptedModel,
  type AgentRunner,
  type FakeScenario,
} from '@caselens/agent';
import {
  RunResponse,
  StartRunResponse,
  newId,
  type RunStatus,
  type RunUsage,
} from '@caselens/contracts';
import { and, cases, eq, messages, organizationSettings, runs, surfaces } from '@caselens/db';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { CAP_MESSAGES, type RunCap } from '../features/runs/caps';
import type { Config } from '../platform/config';
import { API_PREFIX } from '../platform/http';
import { runCostPolicy } from '../runtime';
import { actionBody, formCard, interactionBody, publishOffers, refundCard } from './action-support';
import { captureLogs, createAgentBed, waitFor, type AgentBed } from './agent-support';
import { isBlocking, pauseAtEvent, question, serve, type Api } from './api-support';
import { createTenant, type Tenant } from './integration';

const BUDGETS = {
  maxSteps: 12,
  maxToolCalls: 20,
  maxOutputTokens: 8000,
  timeoutMs: 120_000,
  repairAttempts: 2,
};
const CAP_REFUSED = 'run start refused: an organization cap is reached';
const at = (iso: string) => new Date(iso);

describe('run caps and the kill switch (ADR 0014, D9)', () => {
  let bed: AgentBed;
  let foreign: Tenant;
  let api: Api;
  let clock = at('2031-01-01T00:00:00.000Z');
  const logs = captureLogs();

  const db = () => bed.harness.database.db;

  const setCaps = async (
    caps: { dailyRunCap?: number; monthlySpendCeilingMicros?: number },
    tenant: Tenant = bed.tenant,
  ) => {
    const values = {
      organizationId: tenant.organizationId,
      runMaxSteps: BUDGETS.maxSteps,
      runMaxToolCalls: BUDGETS.maxToolCalls,
      runMaxOutputTokens: BUDGETS.maxOutputTokens,
      runTimeoutMs: BUDGETS.timeoutMs,
      repairAttempts: BUDGETS.repairAttempts,
      retentionDays: 30,
      ...caps,
    };
    await db()
      .insert(organizationSettings)
      .values(values)
      .onConflictDoUpdate({ target: organizationSettings.organizationId, set: values });
  };

  const plantRun = async (
    sessionId: string,
    startedAt: Date,
    options: { costMicros?: number | null; status?: RunStatus; tenant?: Tenant } = {},
  ) => {
    const tenant = options.tenant ?? bed.tenant;
    const status = options.status ?? 'completed';
    const id = newId('run');
    await db()
      .insert(runs)
      .values({
        id,
        organizationId: tenant.organizationId,
        sessionId,
        startedBy: tenant.users.tier2.id,
        status,
        phase: 'gathering',
        model: 'fake',
        budgets: BUDGETS,
        costMicros: options.costMicros ?? null,
        errorCode: status === 'interrupted' ? 'interrupted' : null,
        heartbeatAt: startedAt,
        startedAt,
        finishedAt: status === 'interrupted' ? null : startedAt,
      });
    return id;
  };

  const message = async (
    target: Api,
    sessionId: string,
    body: unknown = question(),
    tenant: Tenant = bed.tenant,
  ) =>
    target.post(
      `${API_PREFIX}/sessions/${sessionId}/messages`,
      await target.cookie('tier2', tenant),
      body,
    );

  const interact = async (target: Api, sessionId: string, body: unknown) =>
    target.post(
      `${API_PREFIX}/sessions/${sessionId}/interactions`,
      await target.cookie('tier2'),
      body,
    );

  const retry = async (target: Api, runId: string) =>
    target.post(`${API_PREFIX}/runs/${runId}/retry`, await target.cookie('tier2'));

  const settled = (target: Api, sessionId: string, tenant: Tenant = bed.tenant) =>
    waitFor(async () => {
      const state = await target.runtime.runs.readStreamState(tenant.organizationId, sessionId);
      return state?.activeRunId === null;
    });

  const storedFor = async (sessionId: string) => ({
    messages: (await db().select().from(messages).where(eq(messages.sessionId, sessionId))).length,
    runs: (await db().select().from(runs).where(eq(runs.sessionId, sessionId))).length,
  });

  const storedSurface = async (sessionId: string) =>
    db().select().from(surfaces).where(eq(surfaces.sessionId, sessionId));

  const formSession = async () => {
    const { sessionId } = await bed.newCase('HG-1001');
    const rev = await publishOffers(api, bed.tenant.organizationId, sessionId, {
      form: formCard(),
    });
    return { sessionId, rev };
  };

  const secondsUntil = (iso: string) =>
    String(Math.ceil((Date.parse(iso) - clock.getTime()) / 1000));

  const expectCapRefusal = (response: LightMyRequestResponse, cap: RunCap, until: string) => {
    expect(response.statusCode, response.body).toBe(429);
    expect(response.headers['retry-after']).toBe(secondsUntil(until));
    const body = response.json<{ error: { code: string; message: string } }>();
    expect(body.error).toMatchObject({ code: 'too_many_requests', message: CAP_MESSAGES[cap] });
    expect(body.error.message).not.toMatch(/\d/);
    expect(body.error).not.toHaveProperty('reason');
  };

  /** The whole answer, so that it can hold no amount and nothing of another run. */
  const expectOtherRunsRefusal = (response: LightMyRequestResponse) => {
    expect(response.statusCode, response.body).toBe(429);
    expect(response.headers['retry-after']).toBe('30');
    expect(response.json()).toEqual({
      error: {
        code: 'too_many_requests',
        message:
          "Other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.",
        requestId: expect.any(String) as string,
        reason: 'other_runs_active',
      },
    });
  };

  const refusalLines = () => logs.lines.filter((line) => line['msg'] === CAP_REFUSED);

  const sdkAgent = (overrides: Partial<Config['agent']>): Config['agent'] => ({
    ...bed.harness.config.agent,
    runner: 'sdk',
    prices: undefined,
    modelCallsOff: false,
    ...overrides,
  });

  beforeAll(async () => {
    bed = await createAgentBed();
    foreign = await createTenant(bed.harness);
    api = await serve(bed, createFakeRunner(), {
      logs,
      runtimeOptions: { now: () => clock },
    });
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await api.close();
    await bed.close();
  });

  it('refuses a message, an interaction and a retry at the daily cap, and starts each below it', async () => {
    clock = at('2031-05-15T10:00:00.000Z');
    await setCaps({ dailyRunCap: 2, monthlySpendCeilingMicros: 50_000_000 });
    const first = await bed.newCase('HG-1001');
    const second = await bed.newCase('HG-1001');
    const blocked = await bed.newCase('HG-1001');
    const form = await formSession();
    const resumable = await bed.newCase('HG-1001');
    const interrupted = await plantRun(resumable.sessionId, at('2031-05-14T10:00:00.000Z'), {
      status: 'interrupted',
    });
    const linesBefore = refusalLines().length;

    expect((await message(api, first.sessionId)).statusCode).toBe(202);
    await settled(api, first.sessionId);
    expect((await message(api, second.sessionId)).statusCode).toBe(202);
    await settled(api, second.sessionId);

    const submit = interactionBody('form', 'submit', { note: 'A late parcel' }, form.rev);
    const byMessage = await message(api, blocked.sessionId);
    const byInteraction = await interact(api, form.sessionId, submit);
    const byRetry = await retry(api, interrupted);

    for (const refused of [byMessage, byInteraction, byRetry]) {
      expectCapRefusal(refused, 'daily_runs', '2031-05-16T00:00:00.000Z');
    }
    expect(await storedFor(blocked.sessionId)).toEqual({ messages: 0, runs: 0 });
    expect(await storedFor(form.sessionId)).toEqual({ messages: 0, runs: 0 });
    const [kept] = await db().select().from(runs).where(eq(runs.id, interrupted));
    expect(kept).toMatchObject({ status: 'interrupted', attempt: 1 });

    const lines = refusalLines().slice(linesBefore);
    expect(lines.map((line) => line['start'])).toEqual(['message', 'interaction', 'retry']);
    for (const line of lines) {
      expect(line).toMatchObject({
        level: 40,
        cap: 'daily_runs',
        organizationId: bed.tenant.organizationId,
        userId: bed.tenant.users.tier2.id,
      });
      expect(Object.keys(line)).not.toContain('dailyRunCap');
    }
    expect(
      logs.lines.filter(
        (line) => line['msg'] === 'request rejected' && line['code'] === 'too_many_requests',
      ),
    ).toEqual([]);

    const theirs = await bed.newCase('HG-1001', foreign);
    expect((await message(api, theirs.sessionId, question(), foreign)).statusCode).toBe(202);
    await settled(api, theirs.sessionId, foreign);

    await setCaps({ dailyRunCap: 3 });
    const resumed = await retry(api, interrupted);
    expect(resumed.statusCode, resumed.body).toBe(202);
    expect(RunResponse.parse(resumed.json()).run.id).toBe(interrupted);
    await settled(api, resumable.sessionId);
    expect((await interact(api, form.sessionId, submit)).statusCode).toBe(202);
    await settled(api, form.sessionId);
    expectCapRefusal(
      await message(api, blocked.sessionId),
      'daily_runs',
      '2031-05-16T00:00:00.000Z',
    );
  });

  it('refuses at the monthly ceiling and counts only its own organization', async () => {
    clock = at('2031-06-10T12:00:00.000Z');
    await setCaps({ dailyRunCap: 1, monthlySpendCeilingMicros: 1_000 });
    const theirs = await bed.newCase('HG-1001', foreign);
    for (let index = 0; index < 3; index += 1) {
      await plantRun(theirs.sessionId, clock, { costMicros: 5_000, tenant: foreign });
    }
    const spent = await bed.newCase('HG-1001');
    await plantRun(spent.sessionId, at('2031-06-01T00:00:00.000Z'), { costMicros: 999 });
    await plantRun(spent.sessionId, at('2031-05-31T23:59:59.999Z'), { costMicros: 1_000_000 });
    const target = await bed.newCase('HG-1001');

    expect((await message(api, target.sessionId)).statusCode).toBe(202);
    await settled(api, target.sessionId);

    await setCaps({ dailyRunCap: 100 });
    await plantRun(spent.sessionId, at('2031-06-02T00:00:00.000Z'), { costMicros: 1 });
    const linesBefore = refusalLines().length;
    const next = await bed.newCase('HG-1001');
    expectCapRefusal(
      await message(api, next.sessionId),
      'monthly_spend',
      '2031-07-01T00:00:00.000Z',
    );
    expect(await storedFor(next.sessionId)).toEqual({ messages: 0, runs: 0 });
    expect(refusalLines().slice(linesBefore)).toEqual([
      expect.objectContaining({ cap: 'monthly_spend', uncostedRuns: 1 }),
    ]);

    await setCaps({ monthlySpendCeilingMicros: 1_001 });
    expect((await message(api, next.sessionId)).statusCode).toBe(202);
    await settled(api, next.sessionId);
  });

  it('starts exactly one of two runs that overlap on the last place of the day', async () => {
    clock = at('2031-07-03T09:00:00.000Z');
    await setCaps({ dailyRunCap: 1, monthlySpendCeilingMicros: 50_000_000 });
    const one = await bed.newCase('HG-1001');
    const two = await bed.newCase('HG-1001');
    const pause = pauseAtEvent(api.runtime, 'run.started');

    const first = message(api, one.sessionId);
    const holder = await pause.reached;
    let secondAnswered = false;
    const second = message(api, two.sessionId).finally(() => {
      secondAnswered = true;
    });
    await waitFor(async () => secondAnswered || (await isBlocking(bed, holder)));
    const overlapped = !secondAnswered;
    pause.release();
    const answers = await Promise.all([first, second]);

    expect(answers.map((answer) => answer.statusCode)).toEqual([202, 429]);
    expect(overlapped).toBe(true);
    expect(await storedFor(two.sessionId)).toEqual({ messages: 0, runs: 0 });
    await settled(api, one.sessionId);
  });

  it('makes an overlapping start wait for the lock, then read the spend another run recorded', async () => {
    clock = at('2031-07-20T09:00:00.000Z');
    await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 500 });
    const spent = await bed.newCase('HG-1001');
    await plantRun(spent.sessionId, at('2031-07-01T00:00:00.000Z'), { costMicros: 499 });
    const one = await bed.newCase('HG-1001');
    const opener = await bed.newCase('HG-1001');
    const pause = pauseAtEvent(api.runtime, 'run.started');

    const first = message(api, opener.sessionId);
    const holder = await pause.reached;
    await plantRun(spent.sessionId, at('2031-07-02T00:00:00.000Z'), { costMicros: 1 });
    let secondAnswered = false;
    const second = message(api, one.sessionId).finally(() => {
      secondAnswered = true;
    });
    await waitFor(async () => secondAnswered || (await isBlocking(bed, holder)));
    const overlapped = !secondAnswered;
    pause.release();
    const answers = await Promise.all([first, second]);

    expect(overlapped).toBe(true);
    expect(answers.map((answer) => answer.statusCode)).toEqual([202, 429]);
    expectCapRefusal(answers[1], 'monthly_spend', '2031-08-01T00:00:00.000Z');
    expect(await storedFor(one.sessionId)).toEqual({ messages: 0, runs: 0 });
    await settled(api, opener.sessionId);
  });

  describe('the reservation of active runs', () => {
    const WORST_CASE = 559_990;
    const ROOM_FOR_ONE = 1_000_000;
    const estimateCost = (usage: RunUsage) =>
      estimateCostMicros(usage, {
        inputMicrosPerMillionTokens: 2_000_000,
        outputMicrosPerMillionTokens: 10_000_000,
      });

    const withPaid = async (
      scenario: FakeScenario,
      work: (paid: Api) => Promise<void>,
      options: { modelCallsOff?: boolean; estimateCost?: typeof estimateCost } = {},
    ) => {
      const paid = await serve(bed, createFakeRunner({ scenario }), {
        logs,
        runtimeOptions: { now: () => clock, estimateCost, ...options },
      });
      try {
        await work(paid);
      } finally {
        await paid.close();
      }
    };

    const end = async (runId: string) =>
      db().update(runs).set({ status: 'completed' }).where(eq(runs.id, runId));

    it('gives the last place under the ceiling to exactly one of two simultaneous starts', async () => {
      clock = at('2033-01-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const one = await bed.newCase('HG-1001');
      const two = await bed.newCase('HG-1001');
      const linesBefore = refusalLines().length;

      await withPaid('stall', async (paid) => {
        const answers = await Promise.all([
          message(paid, one.sessionId),
          message(paid, two.sessionId),
        ]);

        expect(answers.map((answer) => answer.statusCode).sort()).toEqual([202, 429]);
        const stored = await Promise.all([storedFor(one.sessionId), storedFor(two.sessionId)]);
        expect(stored.map((rows) => rows.runs).sort()).toEqual([0, 1]);
        expect(refusalLines().slice(linesBefore)).toEqual([
          expect.objectContaining({
            cap: 'monthly_spend',
            reason: 'other_runs_active',
            reservingRuns: 1,
          }),
        ]);
      });
    });

    it.each([
      ['the real cost alone', false],
      ['the real cost and a reservation', true],
    ])('says that the ceiling is reached when %s leaves no room', async (_name, reserving) => {
      clock = at(reserving ? '2033-10-10T10:00:00.000Z' : '2033-09-10T10:00:00.000Z');
      const until = reserving ? '2033-11-01T00:00:00.000Z' : '2033-10-01T00:00:00.000Z';
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const spent = await bed.newCase('HG-1001');
      const active = await bed.newCase('HG-1001');
      const next = await bed.newCase('HG-1001');
      const resumable = await bed.newCase('HG-1001');
      await plantRun(spent.sessionId, clock, { costMicros: ROOM_FOR_ONE - WORST_CASE + 1 });
      const interrupted = await plantRun(resumable.sessionId, clock, {
        status: 'interrupted',
        costMicros: 0,
      });
      const holding = reserving
        ? await plantRun(active.sessionId, clock, { status: 'gathering' })
        : undefined;
      const linesBefore = refusalLines().length;

      await withPaid('happy', async (paid) => {
        expectCapRefusal(await message(paid, next.sessionId), 'monthly_spend', until);
        expectCapRefusal(await retry(paid, interrupted), 'monthly_spend', until);
      });
      for (const logged of refusalLines().slice(linesBefore)) {
        expect(logged).not.toHaveProperty('reason');
      }
      if (holding !== undefined) await end(holding);
    });

    it('counts what an active run has really used as real cost', async () => {
      clock = at('2033-12-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const active = await bed.newCase('HG-1001');
      const next = await bed.newCase('HG-1001');
      const holding = await plantRun(active.sessionId, clock, {
        status: 'composing',
        costMicros: ROOM_FOR_ONE - WORST_CASE,
      });

      await withPaid('happy', async (paid) => {
        expectOtherRunsRefusal(await message(paid, next.sessionId));
        await db()
          .update(runs)
          .set({ costMicros: ROOM_FOR_ONE - WORST_CASE + 1 })
          .where(eq(runs.id, holding));
        expectCapRefusal(
          await message(paid, next.sessionId),
          'monthly_spend',
          '2034-01-01T00:00:00.000Z',
        );
      });
      await end(holding);
    });

    it('frees what a run did not use when it ends', async () => {
      clock = at('2033-02-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const one = await bed.newCase('HG-1001');
      const two = await bed.newCase('HG-1001');

      await withPaid('happy', async (paid) => {
        const pause = pauseAtEvent(paid.runtime, 'run.finished');
        const started = await message(paid, one.sessionId);
        expect(started.statusCode, started.body).toBe(202);
        await pause.reached;
        const whileActive = await message(paid, two.sessionId);
        pause.release();
        await settled(paid, one.sessionId);

        expectOtherRunsRefusal(whileActive);
        const [ended] = await db().select().from(runs).where(eq(runs.sessionId, one.sessionId));
        expect(ended?.costMicros).toBe(840 * 2 + 280 * 10);
        expect((await message(paid, two.sessionId)).statusCode).toBe(202);
        await settled(paid, two.sessionId);
      });
    });

    it('frees the reservation of a run that the reaper marks interrupted', async () => {
      clock = at('2033-03-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const abandoned = await bed.newCase('HG-1001');
      const next = await bed.newCase('HG-1001');
      const runId = await plantRun(abandoned.sessionId, at('2033-03-10T09:59:00.000Z'), {
        status: 'gathering',
        costMicros: 1_000,
      });

      await withPaid('happy', async (paid) => {
        expectOtherRunsRefusal(await message(paid, next.sessionId));

        expect(await paid.runtime.runs.reapInOrganization(bed.tenant.organizationId)).toBe(1);
        const [row] = await db().select().from(runs).where(eq(runs.id, runId));
        expect(row).toMatchObject({ status: 'interrupted', costMicros: 1_000 });

        expect((await message(paid, next.sessionId)).statusCode).toBe(202);
        await settled(paid, next.sessionId);
      });
    });

    it('checks a retry against the reservation of another run', async () => {
      clock = at('2033-04-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: ROOM_FOR_ONE });
      const resumable = await bed.newCase('HG-1001');
      const other = await bed.newCase('HG-1001');
      const interrupted = await plantRun(resumable.sessionId, at('2033-04-09T10:00:00.000Z'), {
        status: 'interrupted',
        costMicros: 1_000,
      });
      const holding = await plantRun(other.sessionId, clock, { status: 'analyzing' });

      await withPaid('happy', async (paid) => {
        expectOtherRunsRefusal(await retry(paid, interrupted));
        const [kept] = await db().select().from(runs).where(eq(runs.id, interrupted));
        expect(kept).toMatchObject({ status: 'interrupted', attempt: 1 });

        await end(holding);
        expect((await retry(paid, interrupted)).statusCode).toBe(202);
        await settled(paid, resumable.sessionId);
      });
    });

    it('counts an active run of the month before, and lets the last exact place start', async () => {
      clock = at('2033-06-01T00:00:10.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 2 * WORST_CASE - 1 });
      const earlier = await bed.newCase('HG-1001');
      const next = await bed.newCase('HG-1001');
      const holding = await plantRun(earlier.sessionId, at('2033-05-31T23:59:50.000Z'), {
        status: 'composing',
      });

      await withPaid('happy', async (paid) => {
        expectOtherRunsRefusal(await message(paid, next.sessionId));
        await setCaps({ monthlySpendCeilingMicros: 2 * WORST_CASE });
        expect((await message(paid, next.sessionId)).statusCode).toBe(202);
        await settled(paid, next.sessionId);
      });
      await end(holding);
    });

    it.each([
      ['the kill switch', { modelCallsOff: true }],
      ['the fake runner', { estimateCost: () => 0 }],
    ])('reserves nothing with %s', async (_name, options) => {
      clock = at('2033-08-10T10:00:00.000Z');
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 1 });
      const earlier = await bed.newCase('HG-1001');
      const next = await bed.newCase('HG-1001');
      const holding = await plantRun(earlier.sessionId, clock, { status: 'gathering' });

      await withPaid(
        'happy',
        async (paid) => {
          expect((await message(paid, next.sessionId)).statusCode).toBe(202);
          await settled(paid, next.sessionId);
        },
        options,
      );
      await end(holding);
    });
  });

  describe('with the process in a time zone far from UTC', () => {
    beforeAll(() => {
      vi.stubEnv('TZ', 'Pacific/Kiritimati');
    });

    afterAll(() => {
      vi.unstubAllEnvs();
    });

    it('opens the day again at midnight UTC', async () => {
      await setCaps({ dailyRunCap: 1, monthlySpendCeilingMicros: 50_000_000 });
      const done = await bed.newCase('HG-1001');
      await plantRun(done.sessionId, at('2031-08-14T23:59:59.999Z'));
      const target = await bed.newCase('HG-1001');

      clock = at('2031-08-14T23:59:59.999Z');
      expect(new Date(clock).getDate()).toBe(15);
      expectCapRefusal(
        await message(api, target.sessionId),
        'daily_runs',
        '2031-08-15T00:00:00.000Z',
      );

      clock = at('2031-08-15T00:00:00.000Z');
      expect((await message(api, target.sessionId)).statusCode).toBe(202);
      await settled(api, target.sessionId);
    });

    it('opens the month again on its first day, UTC', async () => {
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 1_000 });
      const spent = await bed.newCase('HG-1001');
      await plantRun(spent.sessionId, at('2031-09-30T23:59:59.999Z'), { costMicros: 1_000 });
      const target = await bed.newCase('HG-1001');

      clock = at('2031-09-30T23:59:59.999Z');
      expectCapRefusal(
        await message(api, target.sessionId),
        'monthly_spend',
        '2031-10-01T00:00:00.000Z',
      );

      clock = at('2031-10-01T00:00:00.000Z');
      expect((await message(api, target.sessionId)).statusCode).toBe(202);
      await settled(api, target.sessionId);
    });
  });

  it('answers a replay at the cap with its stored run', async () => {
    clock = at('2031-11-05T08:00:00.000Z');
    await setCaps({ dailyRunCap: 2, monthlySpendCeilingMicros: 50_000_000 });
    const asked = await bed.newCase('HG-1001');
    const form = await formSession();
    const body = question();
    const submit = interactionBody('form', 'submit', { note: 'A late parcel' }, form.rev);

    const started = await message(api, asked.sessionId, body);
    await settled(api, asked.sessionId);
    const submitted = await interact(api, form.sessionId, submit);
    await settled(api, form.sessionId);
    expect([started.statusCode, submitted.statusCode]).toEqual([202, 202]);
    const other = await bed.newCase('HG-1001');
    expectCapRefusal(await message(api, other.sessionId), 'daily_runs', '2031-11-06T00:00:00.000Z');

    const replayed = await message(api, asked.sessionId, body);
    const resubmitted = await interact(api, form.sessionId, submit);

    expect(replayed.statusCode).toBe(200);
    expect(StartRunResponse.parse(replayed.json())).toMatchObject({
      duplicate: true,
      run: { id: StartRunResponse.parse(started.json()).run.id },
    });
    expect(resubmitted.statusCode).toBe(200);
    expect(StartRunResponse.parse(resubmitted.json())).toMatchObject({
      duplicate: true,
      run: { id: StartRunResponse.parse(submitted.json()).run.id },
    });
  });

  it('lets an action request and an approval decision through while a run start holds the organization lock', async () => {
    clock = at('2031-12-01T08:00:00.000Z');
    await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 50_000_000 });
    const pending = await bed.newCase('HG-1002');
    await db()
      .update(cases)
      .set({ assigneeUserId: bed.tenant.users.tier1.id })
      .where(eq(cases.id, pending.caseId));
    const big = refundCard(5_700);
    const pendingRev = await publishOffers(api, bed.tenant.organizationId, pending.sessionId, {
      refund: big,
    });
    const requested = await api.post(
      `${API_PREFIX}/sessions/${pending.sessionId}/actions`,
      await api.cookie('tier1'),
      actionBody('refund', big, pendingRev),
    );
    expect(requested.statusCode, requested.body).toBe(202);
    const approvalId = requested.json<{ action: { approval: { id: string } } }>().action.approval
      .id;
    const acting = await bed.newCase('HG-1002');
    const small = refundCard(100);
    const actingRev = await publishOffers(api, bed.tenant.organizationId, acting.sessionId, {
      refund: small,
    });
    const one = await bed.newCase('HG-1001');
    const two = await bed.newCase('HG-1001');
    const pause = pauseAtEvent(api.runtime, 'run.started');

    const first = message(api, one.sessionId);
    const holder = await pause.reached;
    const unblocked = <T>(work: Promise<T>) =>
      Promise.race([
        work,
        new Promise<never>((_resolve, reject) => {
          setTimeout(() => {
            reject(new Error('blocked behind the run start'));
          }, 10_000);
        }),
      ]);
    const action = await unblocked(
      api.post(
        `${API_PREFIX}/sessions/${acting.sessionId}/actions`,
        await api.cookie('tier2'),
        actionBody('refund', small, actingRev),
      ),
    );
    const decision = await unblocked(
      api.post(`${API_PREFIX}/approvals/${approvalId}/decision`, await api.cookie('manager'), {
        decision: 'approve',
      }),
    );
    let secondAnswered = false;
    const second = message(api, two.sessionId).finally(() => {
      secondAnswered = true;
    });
    await waitFor(async () => secondAnswered || (await isBlocking(bed, holder)));
    const waited = !secondAnswered;
    pause.release();
    const answers = await Promise.all([first, second]);

    expect(action.statusCode, action.body).toBeLessThan(500);
    expect(decision.statusCode, decision.body).toBe(200);
    expect(waited).toBe(true);
    expect(answers.map((answer) => answer.statusCode)).toEqual([202, 202]);
    await settled(api, one.sessionId);
    await settled(api, two.sessionId);
  });

  it('writes each model step into the run before its phase ends', async () => {
    const slow = await serve(bed, createFakeRunner({ scenario: 'slow', slowStepDelayMs: 300 }));
    try {
      await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 50_000_000 });
      const { sessionId } = await bed.newCase('HG-1001');
      const started = StartRunResponse.parse((await message(slow, sessionId)).json()).run;

      await waitFor(async () => {
        const [row] = await db().select().from(runs).where(eq(runs.id, started.id));
        return row?.phase === 'gathering' && row.inputTokens > 0;
      });
      await slow.runtime.runs.cancelRun(bed.principal('tier2'), started.id, 'test-cancel');
      const [row] = await db().select().from(runs).where(eq(runs.id, started.id));
      expect(row).toMatchObject({ status: 'cancelled' });
      expect(row?.inputTokens).toBeGreaterThan(0);
    } finally {
      await slow.close();
    }
  });

  describe('the kill switch', () => {
    it('publishes the template fallback, calls no provider and records a cost of zero', async () => {
      const model = scriptedModel([]);
      const provider = createSdkRunner({ model, name: 'anthropic:stub' });
      const sessions: unknown[] = [];
      const guarded: AgentRunner = {
        model: provider.model,
        createSession: (input) => {
          sessions.push(input);
          return provider.createSession(input);
        },
      };
      const policy = runCostPolicy(sdkAgent({ modelCallsOff: true }));
      expect(policy.costUnknown).toBe(true);
      const off = await serve(bed, guarded, { runtimeOptions: { ...policy, now: () => clock } });
      try {
        clock = at('2032-01-10T10:00:00.000Z');
        await setCaps({ dailyRunCap: 1, monthlySpendCeilingMicros: 50_000_000 });
        const { sessionId } = await bed.newCase('HG-1001');

        const response = await message(off, sessionId);
        expect(response.statusCode, response.body).toBe(202);
        const { run } = StartRunResponse.parse(response.json());
        await settled(off, sessionId);
        expect(sessions).toEqual([]);
        expect(model.doStreamCalls).toEqual([]);

        const rows = await bed.rowsOf(run.id, sessionId);
        expect(rows.run).toMatchObject({
          status: 'awaiting_user',
          errorCode: null,
          inputTokens: 0,
          outputTokens: 0,
          costMicros: 0,
        });
        expect(rows.surface?.document.surfaceId).toBe('case-view');
        expect(JSON.stringify(rows.surface?.document)).toContain('Case facts');
        const agentMessages = rows.messages.filter((row) => row.role === 'agent');
        expect(agentMessages).toHaveLength(1);
        expect(agentMessages[0]?.content).toMatch(/AI model is switched off/);
        const types = (await bed.eventsOf(sessionId)).map((event) => event.type);
        expect(types).toEqual([
          'run.started',
          'run.phase',
          'text.delta',
          'surface.snapshot',
          'run.finished',
        ]);

        const another = await bed.newCase('HG-1001');
        expectCapRefusal(
          await message(off, another.sessionId),
          'daily_runs',
          '2032-01-11T00:00:00.000Z',
        );
      } finally {
        await off.close();
      }
    });
  });

  describe('a run whose cost is unknown', () => {
    it('is refused with the SDK runner and no prices, and the fake runner starts', async () => {
      const unknownLogs = captureLogs();
      const model = scriptedModel([]);
      const sdk = await serve(bed, createSdkRunner({ model, name: 'anthropic:stub' }), {
        logs: unknownLogs,
        runtimeOptions: runCostPolicy(sdkAgent({})),
      });
      const fake = await serve(bed, createFakeRunner(), {
        runtimeOptions: runCostPolicy(sdkAgent({ runner: 'fake' })),
      });
      try {
        clock = at('2032-02-01T10:00:00.000Z');
        await setCaps({ dailyRunCap: 100, monthlySpendCeilingMicros: 50_000_000 });
        const { sessionId } = await bed.newCase('HG-1001');
        const resumable = await bed.newCase('HG-1001');
        const interrupted = await plantRun(resumable.sessionId, at('2032-01-31T10:00:00.000Z'), {
          status: 'interrupted',
        });

        const form = await formSession();
        const surfaceBefore = await storedSurface(form.sessionId);
        const submit = interactionBody('form', 'submit', { note: 'A late parcel' }, form.rev);

        const refused = await message(sdk, sessionId);
        const refusedCard = await interact(sdk, form.sessionId, submit);
        const refusedRetry = await retry(sdk, interrupted);

        for (const answer of [refused, refusedCard, refusedRetry]) {
          expect(answer.statusCode, answer.body).toBe(503);
          expect(answer.json()).toMatchObject({
            error: {
              code: 'service_unavailable',
              message: expect.stringMatching(/model prices/) as unknown,
              reason: 'prices_not_set',
            },
          });
          expect(answer.body).not.toMatch(/AGENT_|anthropic|stub|micros/i);
        }
        expect(await storedFor(sessionId)).toEqual({ messages: 0, runs: 0 });
        expect(await storedFor(form.sessionId)).toEqual({ messages: 0, runs: 0 });
        expect(await storedSurface(form.sessionId)).toEqual(surfaceBefore);
        const [keptRun] = await db().select().from(runs).where(eq(runs.id, interrupted));
        expect(keptRun).toMatchObject({ status: 'interrupted', attempt: 1 });
        expect(model.doStreamCalls).toEqual([]);
        expect(
          unknownLogs.lines
            .filter((line) => line['reason'] === 'prices_not_set')
            .map((line) => line['start']),
        ).toEqual(['message', 'interaction', 'retry']);

        const notAllowed = await sdk.post(
          `${API_PREFIX}/sessions/${sessionId}/messages`,
          await sdk.cookie('admin'),
          question(),
        );
        expect(notAllowed.statusCode, notAllowed.body).toBe(403);
        expect(notAllowed.json<{ error: object }>().error).not.toHaveProperty('reason');

        const started = await message(fake, sessionId);
        expect(started.statusCode).toBe(202);
        await settled(fake, sessionId);
        const [row] = await db()
          .select()
          .from(runs)
          .where(
            and(
              eq(runs.sessionId, sessionId),
              eq(runs.id, StartRunResponse.parse(started.json()).run.id),
            ),
          );
        expect(row?.costMicros).toBe(0);
      } finally {
        await sdk.close();
        await fake.close();
      }
    });

    it('gives no reason when the server is closing, even without prices', async () => {
      const sdk = await serve(bed, createSdkRunner({ model: scriptedModel([]), name: 'x:stub' }), {
        runtimeOptions: runCostPolicy(sdkAgent({})),
      });
      try {
        const { sessionId } = await bed.newCase('HG-1001');
        await sdk.runtime.runs.shutdown(1_000);
        const answer = await message(sdk, sessionId);
        expect(answer.statusCode, answer.body).toBe(503);
        const { error } = answer.json<{ error: { code: string; message: string } }>();
        expect(error).toMatchObject({ code: 'service_unavailable' });
        expect(error.message).not.toMatch(/model prices/);
        expect(error).not.toHaveProperty('reason');
      } finally {
        await sdk.close();
      }
    });
  });
});
