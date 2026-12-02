import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { newId } from '@caselens/contracts';
import {
  MIGRATIONS_FOLDER,
  applyAppRole,
  cases,
  createDatabase,
  datasets,
  ensureDatabaseExists,
  events,
  resetDatabase,
  runMigrations,
  sessions,
  sql,
  type DatabaseHandle,
} from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createAuth } from '../platform/auth';
import { integrationUrls } from './integration';

const DATABASE = 'caselens_migration_test';
const NEW_TABLES = ['messages', 'runs', 'surfaces', 'tool_executions'];

function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function migrationsUpTo(last: number): { folder: string; dispose(): void } {
  const folder = mkdtempSync(path.join(tmpdir(), 'caselens-migrations-'));
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = path.join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  for (const entry of journal.entries.filter((candidate) => candidate.idx > last)) {
    unlinkSync(path.join(folder, `${entry.tag}.sql`));
    unlinkSync(path.join(folder, 'meta', `${String(entry.idx).padStart(4, '0')}_snapshot.json`));
  }
  journal.entries = journal.entries.filter((entry) => entry.idx <= last);
  writeFileSync(journalPath, JSON.stringify(journal));
  return {
    folder,
    dispose: () => {
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

async function violation(
  statement: Promise<unknown>,
): Promise<{ code?: string; constraint?: string }> {
  try {
    await statement;
  } catch (error) {
    let current: unknown = error;
    while (current instanceof Error) {
      const { code, constraint } = current as { code?: string; constraint?: string };
      if (code !== undefined) return { code, ...(constraint ? { constraint } : {}) };
      current = current.cause;
    }
    throw error;
  }
  throw new Error('The statement was accepted');
}

describe('migration 0001 (runs, messages, surfaces, tool executions)', () => {
  const { config, serverAdminUrl } = integrationUrls();
  const adminUrl = withDatabase(serverAdminUrl, DATABASE);
  const appUrl = withDatabase(config.database.url, DATABASE);
  let handle: DatabaseHandle;

  const tablesNow = async () => {
    const result = await handle.db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public'`,
    );
    return result.rows.map((row) => row.table_name);
  };

  const insertRun = (
    id: string,
    organizationId: string,
    sessionId: string,
    userId: string,
    status: string,
  ) =>
    handle.db.execute(sql`
      insert into runs (id, organization_id, session_id, started_by, status, model, budgets)
      values (${id}, ${organizationId}, ${sessionId}, ${userId}, ${status}, 'fake', '{}'::jsonb)`);

  beforeAll(async () => {
    await ensureDatabaseExists(serverAdminUrl, DATABASE);
    await resetDatabase(adminUrl);
    handle = createDatabase(adminUrl, { maxConnections: 2 });
  });

  afterAll(async () => {
    await handle.close();
  });

  describe('on top of the Phase 3 schema with data in it', () => {
    const organizations = { a: '', b: '' };
    const users = { a: '', b: '' };
    let sessionA = '';
    let sessionB = '';
    let datasetB = '';
    const counts = async () => ({
      cases: (await handle.db.select().from(cases)).length,
      sessions: (await handle.db.select().from(sessions)).length,
      events: (await handle.db.select().from(events)).length,
      datasets: (await handle.db.select().from(datasets)).length,
    });

    it('applies the first migration only, then accepts rows without any run', async () => {
      const previous = migrationsUpTo(0);
      try {
        await runMigrations(adminUrl, previous.folder);
      } finally {
        previous.dispose();
      }
      expect(await tablesNow()).not.toContain('runs');

      const auth = createAuth({
        db: handle.db,
        secret: config.auth.secret,
        appBaseUrl: config.auth.appBaseUrl,
      });
      for (const key of ['a', 'b'] as const) {
        users[key] = await auth.admin.ensureUser({
          email: `migration-${key}@it.example`,
          password: 'migration-test-password',
          name: `Migration ${key}`,
        });
        organizations[key] = await auth.admin.ensureOrganization({
          slug: `migration-${key}`,
          name: `Migration ${key}`,
          creatorUserId: users[key],
        });
      }
      const sessionIds: Record<'a' | 'b', string> = { a: newId('session'), b: newId('session') };
      for (const key of ['a', 'b'] as const) {
        const caseId = newId('case');
        await handle.db.insert(cases).values({
          id: caseId,
          organizationId: organizations[key],
          externalRef: `MIG-${key}`,
          type: 'late_delivery',
          status: 'open',
          orderRef: null,
          customerRef: 'CUS-MIG',
          subject: 'Existing case',
        });
        await handle.db.insert(sessions).values({
          id: sessionIds[key],
          organizationId: organizations[key],
          caseId,
          status: 'active',
          createdBy: users[key],
        });
        await handle.db.insert(events).values({
          organizationId: organizations[key],
          sessionId: sessionIds[key],
          seq: 1,
          type: 'legacy.event',
          payload: {},
        });
      }
      sessionA = sessionIds.a;
      sessionB = sessionIds.b;
      datasetB = newId('dataset');
      await handle.db.insert(datasets).values({
        id: datasetB,
        organizationId: organizations.b,
        sessionId: sessionB,
        toolName: 'getCase',
        columns: [],
        rowCount: 0,
        preview: [],
      });
      expect(await counts()).toEqual({ cases: 2, sessions: 2, events: 2, datasets: 1 });
    });

    it('applies the later migrations on top and keeps every existing row', async () => {
      await runMigrations(adminUrl);

      expect(await tablesNow()).toEqual(expect.arrayContaining(NEW_TABLES));
      expect(await counts()).toEqual({ cases: 2, sessions: 2, events: 2, datasets: 1 });
    });

    it('allows only one active run per session and frees the slot when it ends', async () => {
      const first = newId('run');
      await insertRun(first, organizations.a, sessionA, users.a, 'gathering');

      const clash = await violation(
        insertRun(newId('run'), organizations.a, sessionA, users.a, 'queued'),
      );
      expect(clash).toEqual({ code: '23505', constraint: 'runs_one_active_per_session_uq' });

      await handle.db.execute(sql`update runs set status = 'awaiting_user' where id = ${first}`);
      await insertRun(newId('run'), organizations.a, sessionA, users.a, 'interrupted');
      await insertRun(newId('run'), organizations.a, sessionA, users.a, 'failed');
      await insertRun(newId('run'), organizations.a, sessionA, users.a, 'queued');
    });

    it('rejects a run that pairs one organization with another organizations session', async () => {
      const clash = await violation(
        insertRun(newId('run'), organizations.a, sessionB, users.a, 'failed'),
      );

      expect(clash).toEqual({ code: '23503', constraint: 'runs_session_fk' });
    });

    it('now enforces the foreign keys from events and datasets to runs', async () => {
      const missing = newId('run');
      const eventClash = await violation(
        handle.db.execute(sql`
          insert into events (organization_id, session_id, seq, run_id, type, payload)
          values (${organizations.a}, ${sessionA}, 50, ${missing}, 'x', '{}'::jsonb)`),
      );
      const datasetClash = await violation(
        handle.db.execute(sql`
          insert into datasets (id, organization_id, session_id, run_id, tool_name, columns, row_count, preview)
          values (${newId('dataset')}, ${organizations.a}, ${sessionA}, ${missing}, 'getCase', '[]'::jsonb, 0, '[]'::jsonb)`),
      );

      expect(eventClash).toEqual({ code: '23503', constraint: 'events_run_fk' });
      expect(datasetClash).toEqual({ code: '23503', constraint: 'datasets_run_fk' });
    });

    it('rejects a run reference from another organization on child tables', async () => {
      const runB = newId('run');
      await insertRun(runB, organizations.b, sessionB, users.b, 'failed');

      const execution = await violation(
        handle.db.execute(sql`
          insert into tool_executions (id, organization_id, run_id, tool_call_id, tool_name, args_hash, args_summary, status, duration_ms)
          values (${newId('toolExecution')}, ${organizations.a}, ${runB}, 'c1', 'getCase', 'h', '{}'::jsonb, 'ok', 1)`),
      );
      const crossDataset = await violation(
        handle.db.execute(sql`
          insert into tool_executions (id, organization_id, run_id, tool_call_id, tool_name, args_hash, args_summary, status, dataset_id, duration_ms)
          values (${newId('toolExecution')}, ${organizations.b}, ${runB}, 'c2', 'getCase', 'h', '{}'::jsonb, 'ok', ${newId('dataset')}, 1)`),
      );
      const message = await violation(
        handle.db.execute(sql`
          insert into messages (id, organization_id, session_id, run_id, role, content)
          values (${newId('message')}, ${organizations.a}, ${sessionA}, ${runB}, 'agent', 'x')`),
      );

      expect(execution).toEqual({ code: '23503', constraint: 'tool_executions_run_fk' });
      expect(crossDataset).toEqual({ code: '23503', constraint: 'tool_executions_dataset_fk' });
      expect(message).toEqual({ code: '23503', constraint: 'messages_run_fk' });
    });

    it('keeps one message per client message id in a session', async () => {
      const insert = () =>
        handle.db.execute(sql`
          insert into messages (id, organization_id, session_id, role, content, client_msg_id)
          values (${newId('message')}, ${organizations.a}, ${sessionA}, 'user', 'hi', 'client-1')`);
      await insert();

      expect(await violation(insert())).toEqual({
        code: '23505',
        constraint: 'messages_session_client_msg_uq',
      });
    });

    it('keeps at most one surface per session', async () => {
      const insert = () =>
        handle.db.execute(sql`
          insert into surfaces (session_id, organization_id, rev, catalog_version, document)
          values (${sessionA}, ${organizations.a}, 0, '2026.12', '{}'::jsonb)`);
      await insert();

      expect(await violation(insert())).toMatchObject({ code: '23505' });
    });
  });

  describe('migration 0002 on a database with runs in it', () => {
    it('gives every existing run attempt 1', async () => {
      await resetDatabase(adminUrl);
      const previous = migrationsUpTo(1);
      try {
        await runMigrations(adminUrl, previous.folder);
      } finally {
        previous.dispose();
      }
      const auth = createAuth({
        db: handle.db,
        secret: config.auth.secret,
        appBaseUrl: config.auth.appBaseUrl,
      });
      const userId = await auth.admin.ensureUser({
        email: 'attempt@it.example',
        password: 'migration-test-password',
        name: 'Attempt',
      });
      const organizationId = await auth.admin.ensureOrganization({
        slug: 'attempt',
        name: 'Attempt',
        creatorUserId: userId,
      });
      const caseId = newId('case');
      const sessionId = newId('session');
      await handle.db.insert(cases).values({
        id: caseId,
        organizationId,
        externalRef: 'MIG-ATTEMPT',
        type: 'late_delivery',
        status: 'open',
        orderRef: null,
        customerRef: 'CUS-MIG',
        subject: 'Existing case',
      });
      await handle.db
        .insert(sessions)
        .values({ id: sessionId, organizationId, caseId, status: 'active', createdBy: userId });
      const runId = newId('run');
      await insertRun(runId, organizationId, sessionId, userId, 'interrupted');

      await runMigrations(adminUrl);

      const { rows } = await handle.db.execute<{ attempt: number }>(
        sql`select attempt from runs where id = ${runId}`,
      );
      expect(rows).toEqual([{ attempt: 1 }]);
    });
  });

  describe('from an empty database', () => {
    it('applies every migration and lets the application role use the new tables', async () => {
      await resetDatabase(adminUrl);
      await runMigrations(adminUrl);
      await applyAppRole(adminUrl, appUrl);

      expect(await tablesNow()).toEqual(expect.arrayContaining(NEW_TABLES));
      const privileges = await handle.db.execute<{ table_name: string; privilege_type: string }>(
        sql`select table_name, privilege_type from information_schema.role_table_grants
            where grantee = ${new URL(appUrl).username}
              and table_name in ('runs', 'messages', 'surfaces', 'tool_executions', 'audit_log')`,
      );
      const granted = (table: string) =>
        privileges.rows.filter((row) => row.table_name === table).map((row) => row.privilege_type);
      for (const table of NEW_TABLES) {
        expect(granted(table)).toEqual(
          expect.arrayContaining(['SELECT', 'INSERT', 'UPDATE', 'DELETE']),
        );
      }
      expect(granted('audit_log').sort()).toEqual(['INSERT', 'SELECT']);
    });
  });
});
