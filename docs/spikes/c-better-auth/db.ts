// Stand-in for @caselens/db: the only module that imports Drizzle and owns the schema.
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';

import * as authSchema from './auth-schema';

export function createDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return { db: drizzle(pool, { schema: authSchema }), authSchema, close: () => pool.end() };
}
