import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { pino, type DestinationStream, type Logger } from 'pino';

import type { Config } from '../config';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'agent.apiKey',
  'config.agent.apiKey',
];

export function createLogger(config: Pick<Config, 'log'>, destination?: DestinationStream): Logger {
  const options = {
    level: config.log.level,
    base: { service: 'caselens-api' },
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
  };
  return destination ? pino(options, destination) : pino(options);
}

/** The innermost cause only: Drizzle's wrapper repeats the query's parameters in its message. */
export function describeFailure(error: unknown): { errorCode: string } | { errorMessage: string } {
  let cause = error;
  while (cause instanceof Error && cause.cause instanceof Error) cause = cause.cause;
  if (!(cause instanceof Error)) return { errorMessage: 'unknown error' };
  return 'code' in cause && typeof cause.code === 'string'
    ? { errorCode: cause.code }
    : { errorMessage: cause.message };
}

export function generateRequestId(req: Pick<IncomingMessage, 'headers'>): string {
  const inbound = req.headers[REQUEST_ID_HEADER];
  return typeof inbound === 'string' && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
}
