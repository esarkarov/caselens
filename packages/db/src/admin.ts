import { fileURLToPath } from 'node:url';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

import { AUDIT_LOG_TABLE } from './product-schema';

export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));

const ROLE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

async function withClient<T>(url: string, run: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

export async function runMigrations(
  adminUrl: string,
  migrationsFolder: string = MIGRATIONS_FOLDER,
): Promise<void> {
  await withClient(adminUrl, async (client) => {
    await migrate(drizzle({ client }), { migrationsFolder });
  });
}

export interface AppRoleCredentials {
  role: string;
  password: string;
  database: string;
}

export function parseAppRole(appUrl: string, adminUrl: string): AppRoleCredentials {
  const app = new URL(appUrl);
  const admin = new URL(adminUrl);
  const role = decodeURIComponent(app.username);
  const password = decodeURIComponent(app.password);
  const database = decodeURIComponent(app.pathname.slice(1));
  if (!ROLE_NAME.test(role)) {
    throw new Error('The application role name must match ^[a-z_][a-z0-9_]*$');
  }
  if (role === decodeURIComponent(admin.username)) {
    throw new Error('The application role must differ from the migration (owner) role');
  }
  if (password.length < 12) {
    throw new Error('The application role password must be at least 12 characters');
  }
  if (database.length === 0 || database !== decodeURIComponent(admin.pathname.slice(1))) {
    throw new Error('The application and migration URLs must name the same database');
  }
  return { role, password, database };
}

export async function applyAppRole(adminUrl: string, appUrl: string): Promise<void> {
  const { role, password, database } = parseAppRole(appUrl, adminUrl);
  const roleId = pg.escapeIdentifier(role);
  const dbId = pg.escapeIdentifier(database);
  await withClient(adminUrl, async (client) => {
    await client.query('begin');
    try {
      const existing = await client.query('select 1 from pg_roles where rolname = $1', [role]);
      if (existing.rowCount === 0) {
        await client.query(`create role ${roleId} login`);
      }
      await client.query(
        `alter role ${roleId} with login nosuperuser nocreatedb nocreaterole noreplication nobypassrls password ${pg.escapeLiteral(password)}`,
      );
      await client.query(`grant connect on database ${dbId} to ${roleId}`);
      await client.query(`grant usage on schema public to ${roleId}`);
      await client.query(
        `grant select, insert, update, delete on all tables in schema public to ${roleId}`,
      );
      await client.query(
        `revoke update, delete, truncate on ${pg.escapeIdentifier(AUDIT_LOG_TABLE)} from ${roleId}`,
      );
      await client.query('commit');
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  });
}

/** A reset the connection check refused. Its message names only the database, for the operator. */
export class ResetRefusedError extends Error {
  override readonly name = 'ResetRefusedError';
}

/**
 * Drops every table. With `allowedName`, the connection that would drop them is asked first which
 * database it is on, so a URL that differs from what the caller described changes nothing.
 */
export async function resetDatabase(adminUrl: string, allowedName?: RegExp): Promise<void> {
  await withClient(adminUrl, async (client) => {
    if (allowedName) {
      const { rows } = await client.query<{ name: string }>('select current_database() as name');
      const name = rows[0]?.name ?? '';
      if (!allowedName.test(name)) {
        throw new ResetRefusedError(`Reset refused: the connection is to the database ${name}`);
      }
    }
    await client.query('drop schema if exists drizzle cascade');
    await client.query('drop schema if exists public cascade');
    await client.query('create schema public');
  });
}

export async function ensureDatabaseExists(adminUrl: string, database: string): Promise<boolean> {
  return withClient(adminUrl, async (client) => {
    const found = await client.query('select 1 from pg_database where datname = $1', [database]);
    if (found.rowCount !== 0) return false;
    await client.query(`create database ${pg.escapeIdentifier(database)}`);
    return true;
  });
}
