import { refuseProduction } from '../platform/config';
import { runScript, seedDatabase } from './run-script';

runScript('db:seed', async (config, logger) => {
  refuseProduction(config, 'db:seed');
  await seedDatabase(config, logger);
});
