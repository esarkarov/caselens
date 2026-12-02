import { ensureDatabaseExists, resetDatabase } from '@caselens/db';

import { refuseProduction, requireAdminUrl } from '../platform/config';
import { migrateAndBootstrap, runScript, seedDatabase } from './run-script';

runScript('db:reset', async (config, logger) => {
  refuseProduction(config, 'db:reset');
  const adminUrl = requireAdminUrl(config);
  const server = new URL(adminUrl);
  const database = decodeURIComponent(server.pathname.slice(1));
  server.pathname = '/postgres';
  if (await ensureDatabaseExists(server.toString(), database)) logger.info('database created');
  await resetDatabase(adminUrl);
  logger.warn('database schema dropped');
  await migrateAndBootstrap(config, adminUrl, logger);
  await seedDatabase(config, logger);
});
