export const PACKAGE_NAME = '@caselens/db';

export { and, asc, desc, eq, gt, inArray, lt, sql, type SQL } from 'drizzle-orm';

export {
  applyAppRole,
  ensureDatabaseExists,
  MIGRATIONS_FOLDER,
  parseAppRole,
  resetDatabase,
  runMigrations,
  type AppRoleCredentials,
} from './admin';
export * from './auth-schema';
export {
  createDatabase,
  schema,
  type Database,
  type DatabaseHandle,
  type DatabaseOptions,
  type Executor,
  type Transaction,
} from './client';
export * from './product-schema';
