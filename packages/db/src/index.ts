export const PACKAGE_NAME = '@caselens/db';

export {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  lt,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
export { alias } from 'drizzle-orm/pg-core';

export {
  applyAppRole,
  ensureDatabaseExists,
  MIGRATIONS_FOLDER,
  parseAppRole,
  resetDatabase,
  ResetRefusedError,
  runMigrations,
  type AppRoleCredentials,
} from './admin';
export * from './auth-schema';
export {
  listenOnChannel,
  notifyChannel,
  type ChannelListener,
  type ChannelListenerOptions,
} from './channels';
export {
  createDatabase,
  schema,
  type Database,
  type DatabaseHandle,
  type DatabaseOptions,
  type Executor,
  type Transaction,
} from './client';
export { isUniqueViolation } from './errors';
export * from './product-schema';
