import { applyAppRole, createDatabase, ResetRefusedError, runMigrations } from '@caselens/db';
import type { Logger } from 'pino';

import { createAuth } from '../platform/auth';
import { ConfigError, loadConfig, requireSeedPassword, type Config } from '../platform/config';
import { createLogger, describeFailure } from '../platform/logging';
import { startupFailureText } from '../server';
import { seedFixtures } from './seed';

export async function migrateAndBootstrap(config: Config, adminUrl: string, logger: Logger) {
  await runMigrations(adminUrl);
  logger.info('migrations applied');
  await applyAppRole(adminUrl, config.database.url);
  logger.info('application role bootstrapped');
}

export async function seedDatabase(config: Config, logger: Logger): Promise<void> {
  const password = requireSeedPassword(config);
  const database = createDatabase(config.database.url, { maxConnections: 2 });
  try {
    const auth = createAuth({
      db: database.db,
      secret: config.auth.secret,
      appBaseUrl: config.auth.appBaseUrl,
    });
    await seedFixtures({ db: database.db, admin: auth.admin, password, logger });
  } finally {
    await database.close();
  }
}

export function runScript(name: string, run: (config: Config, logger: Logger) => Promise<void>) {
  let logger: Logger | undefined;
  const execute = async () => {
    const config = loadConfig();
    logger = createLogger(config).child({ script: name });
    await run(config, logger);
    logger.info('done');
  };
  execute().catch((error: unknown) => {
    if (error instanceof ResetRefusedError) {
      process.stderr.write(`${name}: ${error.message}\n`);
    } else if (error instanceof ConfigError || logger === undefined) {
      process.stderr.write(`${name}: ${startupFailureText(error)}\n`);
    } else {
      logger.error(describeFailure(error), 'failed');
    }
    process.exitCode = 1;
  });
}
