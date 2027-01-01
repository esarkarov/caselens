import { createDatabase } from '@caselens/db';

import { buildApp } from './app';
import { createDatabaseEventFeed } from './features/events';
import { createAgentRuntime, createRunner, logRunCostPolicy, runCostPolicy } from './runtime';
import { createAuth } from './platform/auth';
import { loadConfig } from './platform/config';
import { createLogger, describeFailure, type LogFields } from './platform/logging';
import { createRateLimiter } from './platform/rate-limit';
import { installProcessHandlers, reportStartupFailure, startServer } from './server';

const APPROVAL_EXPIRY_INTERVAL_MS = 60_000;

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const startupLog = logger.child({ component: 'startup' } satisfies LogFields);
  const databaseLog = logger.child({ component: 'database' } satisfies LogFields);
  const database = createDatabase(config.database.url, {
    onPoolError: (err) => {
      databaseLog.error(describeFailure(err), 'idle database client failed');
    },
  });
  const auth = createAuth({
    db: database.db,
    secret: config.auth.secret,
    appBaseUrl: config.auth.appBaseUrl,
    logger,
  });
  const costPolicy = runCostPolicy(config.agent);
  logRunCostPolicy(startupLog, costPolicy);
  const runtime = createAgentRuntime({
    db: database.db,
    logger,
    runner: createRunner(config.agent),
    members: auth.port,
    ...costPolicy,
    heartbeatIntervalMs: config.runs.heartbeatIntervalMs,
    staleAfterMs: config.runs.staleAfterMs,
  });
  const { runs, actions } = runtime;
  const app = buildApp({
    logger,
    database,
    auth,
    appBaseUrl: config.auth.appBaseUrl,
    runtime,
    eventFeed: createDatabaseEventFeed({ url: config.database.url, logger }),
    shutdownTimeoutMs: config.shutdownTimeoutMs,
    rateLimiter: createRateLimiter({ settings: config.rateLimits }),
  });
  const server = await startServer({
    app,
    config,
    logger,
    hooks: [
      { name: 'database', close: () => database.close() },
      { name: 'approval expiry', close: () => actions.stopExpirySweep() },
    ],
  });
  runs.startReaper(config.runs.reaperIntervalMs);
  actions.startExpirySweep(APPROVAL_EXPIRY_INTERVAL_MS);
  installProcessHandlers(process, server, logger);
  startupLog.info({ address: server.address }, 'api ready');
}

main().catch((error: unknown) => {
  reportStartupFailure(error, process.stderr);
  process.exit(1);
});
