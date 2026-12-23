import { asc, eq, events, sessions as sessionsTable } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { AppError } from '../platform/errors';
import { createServices } from './fixtures';
import { createHarness, createTenant, insertCase, type Harness, type Tenant } from './integration';

const CONCURRENT_APPENDS = 40;
const CONCURRENT_POOL_SIZE = 20;

describe('transactional event writer', () => {
  let harness: Harness;
  let services: ReturnType<typeof createServices>;
  let tenant: Tenant;

  const newSession = async () => {
    const caseId = await insertCase(harness, tenant.organizationId);
    const session = await services.sessions.getOrCreateSession(
      tenant.organizationId,
      caseId,
      tenant.users.tier1.id,
    );
    return session.id;
  };

  const append = (sessionId: string, n: number) =>
    harness.database.db.transaction((tx) =>
      services.events.appendEvent(tx, {
        organizationId: tenant.organizationId,
        sessionId,
        type: 'test.appended',
        payload: { n },
      }),
    );

  const storedSeqs = async (sessionId: string) => {
    const rows = await harness.database.db
      .select({ seq: events.seq })
      .from(events)
      .where(eq(events.sessionId, sessionId))
      .orderBy(asc(events.seq));
    return rows.map((row) => row.seq);
  };

  const lastSeq = async (sessionId: string) => {
    const [row] = await harness.database.db
      .select({ lastSeq: sessionsTable.lastSeq })
      .from(sessionsTable)
      .where(eq(sessionsTable.id, sessionId));
    return row?.lastSeq;
  };

  const range = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_value, index) => from + index);

  beforeAll(async () => {
    harness = await createHarness({ maxConnections: CONCURRENT_POOL_SIZE });
    services = createServices(harness);
    tenant = await createTenant(harness);
  });

  afterAll(async () => {
    await harness.close();
  });

  it('gives N truly concurrent appends exactly the sequence 1..N', async () => {
    const sessionId = await newSession();

    const results = await Promise.all(
      range(1, CONCURRENT_APPENDS).map((n) => append(sessionId, n)),
    );

    const assigned = results.map((result) => result.seq).sort((x, y) => x - y);
    expect(assigned).toEqual(range(1, CONCURRENT_APPENDS));
    expect(await storedSeqs(sessionId)).toEqual(range(1, CONCURRENT_APPENDS));
    expect(await lastSeq(sessionId)).toBe(CONCURRENT_APPENDS);
  });

  it('leaves no event and no gap when the transaction rolls back', async () => {
    const sessionId = await newSession();
    await append(sessionId, 1);

    await expect(
      harness.database.db.transaction(async (tx) => {
        await services.events.appendEvent(tx, {
          organizationId: tenant.organizationId,
          sessionId,
          type: 'test.rolled_back',
          payload: {},
        });
        throw new Error('caller failed after appending');
      }),
    ).rejects.toThrow('caller failed after appending');

    expect(await storedSeqs(sessionId)).toEqual([1]);
    expect(await lastSeq(sessionId)).toBe(1);
    expect((await append(sessionId, 2)).seq).toBe(2);
  });

  it('keeps sessions independent under interleaved concurrent appends', async () => {
    const [first, second] = await Promise.all([newSession(), newSession()]);
    const perSession = 15;

    await Promise.all(range(1, perSession).flatMap((n) => [append(first, n), append(second, n)]));

    expect(await storedSeqs(first)).toEqual(range(1, perSession));
    expect(await storedSeqs(second)).toEqual(range(1, perSession));
  });

  it('validates the event type and payload as a server error (M-3)', async () => {
    const sessionId = await newSession();
    const attempt = (type: string, payload: unknown) =>
      harness.database.db.transaction((tx) =>
        services.events.appendEvent(tx, {
          organizationId: tenant.organizationId,
          sessionId,
          type,
          payload: payload as Record<string, never>,
        }),
      );

    for (const [type, payload] of [
      ['  ', {}],
      ['ok', [1, 2]],
    ] as const) {
      const error: unknown = await attempt(type, payload).catch((thrown: unknown) => thrown);
      expect(error).toBeInstanceOf(ZodError);
      expect(error).not.toBeInstanceOf(AppError);
    }
    expect(await lastSeq(sessionId)).toBe(0);
  });
});
