import { auditLog, eq, sql } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAuditService } from '../features/audit';
import { createHarness, createTenant, type Harness, type Tenant } from './integration';

const INSUFFICIENT_PRIVILEGE = '42501';

function postgresCode(error: unknown): string | undefined {
  let current: unknown = error;
  while (current instanceof Error) {
    if ('code' in current && typeof current.code === 'string') return current.code;
    current = current.cause;
  }
  return undefined;
}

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
