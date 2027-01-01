import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import type { Principal } from '@caselens/contracts';
import type { FastifyBaseLogger, FastifyRequest, FastifyServerOptions } from 'fastify';
import { pino, type DestinationStream, type LogFn, type Logger, type LoggerOptions } from 'pino';

import type { Config } from '../config';
import { describeFailure } from './describe-failure';
import { currentLogFields, type LogFields } from './log-fields';
import { routeOf } from './request-log';

export { describeFailure, type FailureFields } from './describe-failure';
export { addLogFields, withLogFields, type LogComponent, type LogFields } from './log-fields';
export {
  RequestLogController,
  logAbortedRequest,
  openLogScope,
  resumeLogScope,
  routeOf,
} from './request-log';

export const REQUEST_ID_HEADER = 'x-request-id';

const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

export const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["x-csrf-token"]',
  'agent.apiKey',
  'config.agent.apiKey',
];

/**
 * One line for a read of the audit, the session log (the replay) or usage (ADR 0014, D3). The route
 * is the pattern, never the URL: a query can hold free text. The request id and the organization
 * come from the request's logger.
 */
export function logSensitiveRead(
  request: Pick<FastifyRequest, 'log' | 'method' | 'routeOptions'>,
  principal: Pick<Principal, 'userId'>,
): void {
  request.log.info({ userId: principal.userId, route: routeOf(request) }, 'sensitive read');
}

/** Logs a refusal; past its lines per minute it counts them and reports the count on the next. */
export type RefusalLog = (
  logger: Pick<FastifyBaseLogger, 'warn'>,
  fields: object,
  message: string,
) => void;

const MINUTE_MS = 60_000;

export function createRefusalLog({
  linesPerMinute = 60,
  now = Date.now,
}: { readonly linesPerMinute?: number; readonly now?: () => number } = {}): RefusalLog {
  let windowStart = Number.NEGATIVE_INFINITY;
  let lines = 0;
  let suppressed = 0;
  return (logger, fields, message) => {
    const at = now();
    if (at >= windowStart + MINUTE_MS) {
      windowStart = at;
      lines = 0;
    }
    if (lines >= linesPerMinute) {
      suppressed += 1;
      return;
    }
    lines += 1;
    logger.warn(
      { ...fields, ...(suppressed > 0 ? { suppressedBefore: suppressed } : {}) },
      message,
    );
    suppressed = 0;
  };
}

interface LoggedRequest {
  readonly method?: string;
  readonly host?: string;
  readonly ip?: string;
}

/** Fastify's request fields without the URL: its path holds ids and its query free text. */
export function describeRequest(request: LoggedRequest) {
  return { method: request.method, host: request.host, remoteAddress: request.ip };
}

/** Gives each request's logger `describeRequest`. */
export const requestLoggerWithoutUrl: NonNullable<FastifyServerOptions['childLoggerFactory']> = (
  logger,
  bindings,
  options,
) =>
  logger.child(bindings, {
    ...options,
    serializers: { ...options.serializers, req: describeRequest },
  });

interface LineContext {
  readonly bound: object;
  readonly scope: LogFields;
}

/** The scope's fields, then the line's own; a name the logger already carries is not repeated. */
function mergeFields(line: object, context: object): object {
  const { bound, scope } = context as LineContext;
  return Object.fromEntries(
    Object.entries({ ...scope, ...line }).filter(([name]) => !Object.hasOwn(bound, name)),
  );
}

const NO_TEXT = 'a failure was logged without a text';

/** pino takes an error's message as the text of a line that has none; such a line gets this one. */
function withoutErrorMessage(this: Logger, args: Parameters<LogFn>, method: LogFn): void {
  const [first, text] = args;
  if (first instanceof Error) {
    method.call(this, describeFailure(first), text ?? NO_TEXT);
  } else if (text === undefined && typeof first === 'object' && first !== null && 'err' in first) {
    method.call(this, first, NO_TEXT);
  } else {
    method.apply(this, args);
  }
}

/**
 * The only way out of the API for a line of text. Never given to it (ADR 0014, D6):
 * - `config` secrets, the `cookie`, `set-cookie` and `x-csrf-token` headers, a password, an email,
 *   a person's name;
 * - `messages.content` and `messages.interaction`, a surface or a patch, a prompt, the model's text;
 * - a tool's arguments and result, a dataset's rows;
 * - `actions.args`, `summary` and `decisionReason`, `approvals.reason`;
 * - `request.url`, `query`, `params` and `body`; an error's `message`, query, values and `detail`.
 */
export function createLogger(config: Pick<Config, 'log'>, destination?: DestinationStream): Logger {
  const options: LoggerOptions = {
    level: config.log.level,
    base: { service: 'caselens-api' },
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
    serializers: { err: describeFailure, error: describeFailure },
    mixin: (_line, _level, logger): LineContext => ({
      bound: logger.bindings(),
      scope: currentLogFields(),
    }),
    mixinMergeStrategy: mergeFields,
    hooks: { logMethod: withoutErrorMessage },
  };
  return destination ? pino(options, destination) : pino(options);
}

export function generateRequestId(req: Pick<IncomingMessage, 'headers'>): string {
  const inbound = req.headers[REQUEST_ID_HEADER];
  return typeof inbound === 'string' && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
}
