import type { FastifyInstance } from 'fastify';
import type { Logger } from 'pino';

import { ConfigError, type Config } from './platform/config';
import { describeFailure, type LogFields } from './platform/logging';

/**
 * What the operator reads when the API cannot start. A `ConfigError` names the setting; any other
 * failure is described without its message, which could hold a value such as a connection string.
 */
export function startupFailureText(error: unknown): string {
  if (error instanceof ConfigError) return error.message;
  const { stack, ...fields } = describeFailure(error);
  const described = Object.entries(fields).map(([name, value]) => `${name}=${String(value)}`);
  return [`Start failed: ${described.join(' ')}`, ...(stack ? [stack] : [])].join('\n');
}

export function reportStartupFailure(error: unknown, stderr: Pick<NodeJS.WriteStream, 'write'>) {
  stderr.write(`${startupFailureText(error)}\n`);
}

export interface ShutdownHook {
  readonly name: string;
  close(): Promise<void>;
}

export interface RunningServer {
  readonly address: string;
  shutdown(reason: string): Promise<number>;
}

export interface StartServerOptions {
  app: FastifyInstance;
  config: Pick<Config, 'http' | 'shutdownTimeoutMs'>;
  logger: Logger;
  hooks?: readonly ShutdownHook[];
}

export async function startServer(options: StartServerOptions): Promise<RunningServer> {
  const { app, config, logger, hooks = [] } = options;
  const address = await app.listen({ host: config.http.host, port: config.http.port });

  let closing: Promise<number> | undefined;
  return {
    address,
    shutdown(reason) {
      closing ??= closeGracefully({
        app,
        hooks,
        logger,
        reason,
        timeoutMs: config.shutdownTimeoutMs,
      });
      return closing;
    },
  };
}

interface CloseOptions {
  app: FastifyInstance;
  hooks: readonly ShutdownHook[];
  logger: Logger;
  reason: string;
  timeoutMs: number;
}

async function closeGracefully({
  app,
  hooks,
  logger: parent,
  reason,
  timeoutMs,
}: CloseOptions): Promise<number> {
  const logger = parent.child({ component: 'shutdown' } satisfies LogFields);
  logger.info({ reason }, 'shutting down');

  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<number>((resolve) => {
    timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'graceful shutdown timed out');
      resolve(1);
    }, timeoutMs);
  });

  const drained = (async () => {
    let exitCode = 0;
    try {
      await app.close();
    } catch (err) {
      logger.error(describeFailure(err), 'failed to close HTTP server');
      exitCode = 1;
    }
    for (const hook of [...hooks].reverse()) {
      try {
        await hook.close();
      } catch (err) {
        logger.error({ ...describeFailure(err), hook: hook.name }, 'shutdown hook failed');
        exitCode = 1;
      }
    }
    return exitCode;
  })();

  try {
    const exitCode = await Promise.race([drained, timedOut]);
    logger.info({ exitCode }, 'shutdown complete');
    return exitCode;
  } finally {
    clearTimeout(timer);
  }
}

export interface ProcessLike {
  once(event: 'SIGINT' | 'SIGTERM', listener: () => void): unknown;
  on(
    event: 'unhandledRejection' | 'uncaughtException',
    listener: (reason: unknown) => void,
  ): unknown;
  exit(code: number): void;
}

export function installProcessHandlers(
  proc: ProcessLike,
  server: Pick<RunningServer, 'shutdown'>,
  parent: Logger,
): void {
  const logger = parent.child({ component: 'process' } satisfies LogFields);
  const stop = (reason: string, minimumExitCode: number) => {
    void server.shutdown(reason).then((exitCode) => {
      proc.exit(Math.max(exitCode, minimumExitCode));
    });
  };

  proc.once('SIGINT', () => {
    stop('SIGINT', 0);
  });
  proc.once('SIGTERM', () => {
    stop('SIGTERM', 0);
  });
  proc.on('unhandledRejection', (reason) => {
    logger.fatal(describeFailure(reason), 'unhandled promise rejection');
    stop('unhandledRejection', 1);
  });
  proc.on('uncaughtException', (error) => {
    logger.fatal(describeFailure(error), 'uncaught exception');
    stop('uncaughtException', 1);
  });
}
