import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { createDatabase, ensureDatabaseExists, resetDatabase, sql } from '@caselens/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TEST_PASSWORD, integrationUrls } from './integration';

const API_DIR = fileURLToPath(new URL('../..', import.meta.url));
const TSX = 'node_modules/tsx/dist/cli.mjs';
const HARNESS = fileURLToPath(
  new URL('../../../../tests/e2e/src/harness/server.ts', import.meta.url),
);
const MARKERS = 3;

function onDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** Rows of a few tables in a database this suite must never touch; `null` when it is absent. */
async function rowCounts(url: string): Promise<Record<string, number> | null> {
  const handle = createDatabase(url, { maxConnections: 1 });
  try {
    const counts: Record<string, number> = {};
    for (const table of ['organization', 'cases', 'audit_log']) {
      const { rows } = await handle.db.execute<{ n: number }>(
        sql`select count(*)::int as n from ${sql.identifier(table)}`,
      );
      counts[table] = rows[0]?.n ?? -1;
    }
    return counts;
  } catch {
    return null;
  } finally {
    await handle.close();
  }
}

describe('the end-to-end reset checks the connection that drops the tables', () => {
  const { config, serverAdminUrl, adminUrl: testDatabaseUrl } = integrationUrls();
  const throwaway = `s9_${randomUUID().replaceAll('-', '')}`;
  const adminUrl = onDatabase(serverAdminUrl, throwaway);
  const appUrl = onDatabase(config.database.url, throwaway);
  let before: (Record<string, number> | null)[];

  const onThrowaway = async <T>(
    run: (db: ReturnType<typeof createDatabase>['db']) => Promise<T>,
  ) => {
    const handle = createDatabase(adminUrl, { maxConnections: 1 });
    try {
      return await run(handle.db);
    } finally {
      await handle.close();
    }
  };
  const markers = () =>
    onThrowaway(async (db) => {
      const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from marker`);
      return rows[0]?.n;
    });
  const untouched = async () => [await rowCounts(serverAdminUrl), await rowCounts(testDatabaseUrl)];

  const run = (args: readonly string[]) => {
    const result = spawnSync(process.execPath, args, {
      cwd: API_DIR,
      encoding: 'utf8',
      timeout: 25_000,
      env: {
        DATABASE_URL: appUrl,
        DATABASE_ADMIN_URL: adminUrl,
        BETTER_AUTH_SECRET: config.auth.secret,
        APP_BASE_URL: config.auth.appBaseUrl,
        SEED_PASSWORD: TEST_PASSWORD,
        NODE_ENV: 'test',
        LOG_LEVEL: 'info',
      },
    });
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  };

  beforeAll(async () => {
    before = await untouched();
    await ensureDatabaseExists(serverAdminUrl, throwaway);
    await onThrowaway(async (db) => {
      await db.execute(sql`create table marker (id int primary key)`);
      await db.execute(sql`insert into marker select generate_series(1, ${MARKERS}::int)`);
    });
  });

  afterAll(async () => {
    const server = createDatabase(serverAdminUrl, { maxConnections: 1 });
    try {
      await server.db.execute(
        sql`drop database if exists ${sql.identifier(throwaway)} with (force)`,
      );
    } finally {
      await server.close();
    }
  });

  it('asks the connection, not the URL, for its database', async () => {
    await expect(resetDatabase(adminUrl, /^[a-z0-9_]+_e2e$/)).rejects.toThrow(
      `Reset refused: the connection is to the database ${throwaway}`,
    );
    expect(await markers()).toBe(MARKERS);
  });

  it('refuses in the script the harness runs', async () => {
    const { status, output } = run([TSX, 'src/scripts/e2e-reset.ts']);

    expect(status).not.toBe(0);
    expect(output).toContain(`Reset refused: the connection is to the database ${throwaway}`);
    expect(output).not.toContain('database schema dropped');
    expect(await markers()).toBe(MARKERS);
  });

  it('refuses when the harness describes an e2e database but connects to another', async () => {
    const settings = {
      proxyPort: 0,
      apiPort: 0,
      scenarios: '',
      target: { hosts: ['127.0.0.1'], names: ['caselens_e2e'] },
    };
    const { status, output } = run([
      HARNESS,
      Buffer.from(JSON.stringify(settings)).toString('base64url'),
    ]);

    expect(status).not.toBe(0);
    expect(output).toContain(`Reset refused: the connection is to the database ${throwaway}`);
    expect(output).toContain('harness step failed');
    expect(output).not.toContain('database schema dropped');
    expect(await markers()).toBe(MARKERS);
  });

  it('leaves the development and test databases as they were', async () => {
    const [development, test] = before;
    const [developmentNow, testNow] = await untouched();
    expect(developmentNow).toEqual(development);
    expect(test).not.toBeNull();
    for (const [table, count] of Object.entries(test ?? {})) {
      expect(testNow?.[table], table).toBeGreaterThanOrEqual(count);
    }
  });
});
