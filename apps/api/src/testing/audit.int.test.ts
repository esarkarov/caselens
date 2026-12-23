import { randomUUID } from 'node:crypto';

import { and, auditLog, eq, sql } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAuditService } from '../features/audit';
import {
  createHarness,
  createTenant,
  HARNESS_POOL_SIZE,
  type Harness,
  type Tenant,
} from './integration';

const INSUFFICIENT_PRIVILEGE = '42501';

function postgresCode(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

describe('appendOnce (ADR 0013, 2026-12-22)', () => {
  let harness: Harness;
  let tenant: Tenant;

  const refusal = (subjectId: string) => ({
    actorUserId: tenant.users.tier2.id,
    type: 'action.not_offered',
    subjectType: 'action_offer',
    subjectId,
    requestId: 'req-append-once',
    details: { reason: 'unknown_element' },
  });

  const rowsFor = (subjectId: string) =>
    harness.database.db
      .select({ id: auditLog.id })
      .from(auditLog)
      .where(
        and(eq(auditLog.organizationId, tenant.organizationId), eq(auditLog.subjectId, subjectId)),
      );

  beforeAll(async () => {
    harness = await createHarness();
    tenant = await createTenant(harness);
  });

  afterAll(async () => {
    await harness.close();
  });

  it('writes one row for 20 identical calls at once', async () => {
    const audit = createAuditService(harness.database.db);
    const subjectId = `case-view/${randomUUID()}`;
    await Promise.all(
      Array.from({ length: HARNESS_POOL_SIZE }, () =>
        harness.database.db.execute(sql`select pg_sleep(0.05)`),
      ),
    );

    await Promise.all(
      Array.from({ length: 20 }, () => audit.appendOnce(tenant.organizationId, refusal(subjectId))),
    );

    expect(await rowsFor(subjectId)).toHaveLength(1);
  });

  it('makes an identical call wait for the holder of its key, and a different key not wait', async () => {
    const audit = createAuditService(harness.database.db);
    const held = `case-view/${randomUUID()}`;
    const other = `case-view/${randomUUID()}`;
    const locked = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();

    const holder = harness.database.db.transaction(async (tx) => {
      await audit.appendOnce(tenant.organizationId, refusal(held), tx);
      locked.resolve(undefined);
      await release.promise;
    });
    await locked.promise;

    await audit.appendOnce(tenant.organizationId, refusal(other));
    expect(await rowsFor(other)).toHaveLength(1);
    const identical = audit.appendOnce(tenant.organizationId, refusal(held));
    const state = await Promise.race([
      identical.then(() => 'written'),
      new Promise((resolve) => setTimeout(resolve, 500, 'waiting')),
    ]);
    expect(state).toBe('waiting');

    release.resolve(undefined);
    await holder;
    await identical;
    expect(await rowsFor(held)).toHaveLength(1);
  });
});

describe('audit_log is append-only for the application role', () => {
  let harness: Harness;
  let tenant: Tenant;
  let entryId: string;

  beforeAll(async () => {
    harness = await createHarness();
    tenant = await createTenant(harness);
    const { id } = await createAuditService(harness.database.db).append(tenant.organizationId, {
      actorUserId: tenant.users.manager.id,
      type: 'test.recorded',
      subjectType: 'case',
      subjectId: 'cas_00000000000000000000000000000000',
      requestId: 'req-audit-test',
      details: { reason: 'integration test' },
    });
    entryId = id;
  });

  afterAll(async () => {
    await harness.close();
  });

  it('connects as the restricted application role, not the owner', async () => {
    const result = await harness.database.db.execute<{ current_user: string }>(
      sql`select current_user`,
    );
    const role = result.rows[0]?.current_user;
    expect(role).toBe(decodeURIComponent(new URL(harness.appUrl).username));
    expect(role).not.toBe(decodeURIComponent(new URL(harness.adminUrl).username));
  });

  it('allows INSERT and SELECT', async () => {
    const rows = await harness.database.db.select().from(auditLog).where(eq(auditLog.id, entryId));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      organizationId: tenant.organizationId,
      actorUserId: tenant.users.manager.id,
      type: 'test.recorded',
      sessionId: null,
      requestId: 'req-audit-test',
      details: { reason: 'integration test' },
    });
  });

  it.each([
    ['UPDATE', (id: string) => sql`update audit_log set type = 'tampered' where id = ${id}`],
    ['DELETE', (id: string) => sql`delete from audit_log where id = ${id}`],
    ['TRUNCATE', () => sql`truncate audit_log`],
  ])('rejects %s with a permission error', async (_statement, query) => {
    const error = await harness.database.db.execute(query(entryId)).then(
      () => undefined,
      (caught: unknown) => caught,
    );

    expect(postgresCode(error)).toBe(INSUFFICIENT_PRIVILEGE);
    const [row] = await harness.database.db
      .select({ type: auditLog.type })
      .from(auditLog)
      .where(eq(auditLog.id, entryId));
    expect(row?.type).toBe('test.recorded');
  });
});
