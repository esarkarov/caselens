import { applyAppRole, ensureDatabaseExists, runMigrations } from '@caselens/db';

import { integrationUrls } from './integration';

export default async function setup(): Promise<void> {
  const { serverAdminUrl, adminUrl, appUrl, database } = integrationUrls();
  await ensureDatabaseExists(serverAdminUrl, database);
  await runMigrations(adminUrl);
  await applyAppRole(adminUrl, appUrl);
}
