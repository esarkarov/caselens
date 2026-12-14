/**
 * The end-to-end harness's reset. Unlike `db:reset` it works only on an e2e database, checked on
 * the connection that drops the tables. `--history` also writes the past of a closed case.
 */
import { ensureDatabaseExists, resetDatabase } from '@caselens/db';

import { refuseProduction, requireAdminUrl } from '../platform/config';
import { seedClosedCaseHistory } from './e2e-history';
import { migrateAndBootstrap, runScript, seedDatabase } from './run-script';

const E2E_DATABASE_NAME = /^[a-z0-9_]+_e2e$/;

runScript('e2e:reset', async (config, logger) => {
  refuseProduction(config, 'e2e:reset');
  const adminUrl = requireAdminUrl(config);
  const server = new URL(adminUrl);
  const database = decodeURIComponent(server.pathname.slice(1));
  server.pathname = '/postgres';
  if (E2E_DATABASE_NAME.test(database)) await ensureDatabaseExists(server.toString(), database);
  await resetDatabase(adminUrl, E2E_DATABASE_NAME);
  logger.warn('database schema dropped');
  await migrateAndBootstrap(config, adminUrl, logger);
  await seedDatabase(config, logger);
  if (process.argv.includes('--history')) {
    await seedClosedCaseHistory(config, logger, E2E_DATABASE_NAME);
  }
});
