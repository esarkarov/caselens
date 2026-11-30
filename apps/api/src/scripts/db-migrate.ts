import { requireAdminUrl } from '../platform/config';
import { migrateAndBootstrap, runScript } from './run-script';

runScript('db:migrate', async (config, logger) => {
  await migrateAndBootstrap(config, requireAdminUrl(config), logger);
});
