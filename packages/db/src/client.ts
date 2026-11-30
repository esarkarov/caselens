import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import { authSchema } from './auth-schema';
import { productSchema } from './product-schema';

export const schema = { ...authSchema, ...productSchema };

export type Database = NodePgDatabase<typeof schema>;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Executor = Database | Transaction;

export interface DatabaseOptions {
  maxConnections?: number;
  connectionTimeoutMs?: number;
  onPoolError?: (error: Error) => void;
}

export interface DatabaseHandle {
  readonly db: Database;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createDatabase(url: string, options: DatabaseOptions = {}): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: url,
    max: options.maxConnections ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 5_000,
  });
  pool.on('error', (error) => {
    options.onPoolError?.(error);
  });
  const db = drizzle({ client: pool, schema });

  let closed: Promise<void> | undefined;
  return {
    db,
    async ping() {
      await pool.query('select 1');
    },
    close() {
      closed ??= pool.end();
      return closed;
    },
  };
}
