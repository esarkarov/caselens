import { PACKAGE_NAME as AGENT_PACKAGE } from '@caselens/agent';
import { PACKAGE_NAME as CATALOG_PACKAGE } from '@caselens/catalog';
import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import { PACKAGE_NAME as DB_PACKAGE } from '@caselens/db';
import { PACKAGE_NAME as FIXTURES_PACKAGE } from '@caselens/fixtures';

import { buildApp } from './app';
import { ConfigError, loadConfig } from './platform/config';
import { createLogger } from './platform/logging';
import { installProcessHandlers, startServer } from './server';

const LINKED_PACKAGES = [
  AGENT_PACKAGE,
  CATALOG_PACKAGE,
  CONTRACTS_PACKAGE,
  DB_PACKAGE,
  FIXTURES_PACKAGE,
];

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const app = buildApp({ logger });
  const server = await startServer({ app, config, logger, hooks: [] });
  installProcessHandlers(process, server, logger);
  logger.info({ address: server.address, packages: LINKED_PACKAGES }, 'api ready');
}

main().catch((error: unknown) => {
  const message = error instanceof ConfigError ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  if (!(error instanceof ConfigError) && error instanceof Error && error.stack) {
    process.stderr.write(`${error.stack}\n`);
  }
  process.exit(1);
});
