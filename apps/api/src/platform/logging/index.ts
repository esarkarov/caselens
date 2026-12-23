import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import type { Principal } from '@caselens/contracts';
import type { FastifyBaseLogger, FastifyRequest, FastifyServerOptions } from 'fastify';
import { pino, type DestinationStream, type Logger } from 'pino';

import type { Config } from '../config';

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
  request.log.info(
    { userId: principal.userId, route: `${request.method} ${request.routeOptions.url ?? ''}` },
    'sensitive read',
  );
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
  readonly url?: string;
  readonly host?: string;
  readonly ip?: string;
}

/** Fastify's request fields with the path only: a query string can hold free text (ADR 0014, D6). */
export function describeRequest(request: LoggedRequest) {
  const url = request.url ?? '';
  const query = url.indexOf('?');
  return {
    method: request.method,
    url: query === -1 ? url : url.slice(0, query),
    host: request.host,
    remoteAddress: request.ip,
  };
}

/** Gives each request's logger `describeRequest`, which Fastify's own request lines then use. */
export const requestLoggerWithoutQuery: NonNullable<FastifyServerOptions['childLoggerFactory']> = (
  logger,
  bindings,
  options,
) =>
  logger.child(bindings, {
    ...options,
    serializers: { ...options.serializers, req: describeRequest },
  });

export function createLogger(config: Pick<Config, 'log'>, destination?: DestinationStream): Logger {
  const options = {
    level: config.log.level,
    base: { service: 'caselens-api' },
    redact: { paths: REDACTED_PATHS, censor: '[REDACTED]' },
    serializers: { err: describeFailure, error: describeFailure },
  };
  return destination ? pino(options, destination) : pino(options);
}

export interface FailureFields {
  readonly errorName: string;
  readonly causeName?: string;
  readonly errorCode?: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly issueCodes?: readonly string[];
  readonly providerStatus?: number;
  readonly providerErrorType?: string;
  readonly providerRequestId?: string;
  readonly providerReason?: string;
  readonly stack?: string;
}

const MAX_CAUSES = 10;
const IDENTIFIER = /^[\w.$-]{1,128}$/;

const identifier = (value: unknown): string | undefined =>
  typeof value === 'string' && IDENTIFIER.test(value) ? value : undefined;

const nameOf = (error: Error): string =>
  identifier(error.name === 'Error' ? error.constructor.name : error.name) ?? 'Error';

function causesOf(error: Error): Error[] {
  const chain = [error];
  for (let cause = error.cause; cause instanceof Error && chain.length < MAX_CAUSES;) {
    chain.push(cause);
    cause = cause.cause;
  }
  return chain;
}

/** The frames only. The header repeats the message, which may hold any text, so it is cut. */
function framesOf(error: Error): string | undefined {
  const { stack, message } = error;
  if (typeof stack !== 'string') return undefined;
  const at = message === '' ? stack.indexOf('\n') : stack.indexOf(message);
  if (at === -1) return undefined;
  const frames = stack
    .slice(at + (message === '' ? 0 : message.length))
    .split('\n')
    .filter((line) => /^\s+at \S/.test(line))
    .map((line) => line.trim());
  return frames.length > 0 ? frames.join('\n') : undefined;
}

function issueCodesOf(chain: readonly Error[]): string[] | undefined {
  for (const error of chain) {
    const { issues } = error as { issues?: unknown };
    if (Array.isArray(issues)) {
      return issues.flatMap((issue: unknown) => {
        const code = identifier((issue as { code?: unknown } | null)?.code);
        return code === undefined ? [] : [code];
      });
    }
  }
  return undefined;
}

type ProviderFields = Pick<
  FailureFields,
  'providerStatus' | 'providerErrorType' | 'providerRequestId' | 'providerReason'
>;

const PROVIDER_REASON = /^[a-z_]{1,32}$/;

/**
 * The status, error type, request id and reason `@caselens/agent` keeps of a model provider
 * failure. The reason is a value from that package's fixed list, never provider text.
 */
function providerFieldsOf(chain: readonly Error[]): ProviderFields {
  const link = chain.find((error) => error.name === 'ProviderFailure');
  if (link === undefined) return {};
  const { providerStatus, providerErrorType, providerRequestId, providerReason } = link as {
    providerStatus?: unknown;
    providerErrorType?: unknown;
    providerRequestId?: unknown;
    providerReason?: unknown;
  };
  const status =
    typeof providerStatus === 'number' &&
    Number.isInteger(providerStatus) &&
    providerStatus >= 100 &&
    providerStatus <= 599
      ? providerStatus
      : undefined;
  const type = identifier(providerErrorType);
  const requestId = identifier(providerRequestId);
  const reason =
    typeof providerReason === 'string' && PROVIDER_REASON.test(providerReason)
      ? providerReason
      : undefined;
  return {
    ...(status === undefined ? {} : { providerStatus: status }),
    ...(type === undefined ? {} : { providerErrorType: type }),
    ...(requestId === undefined ? {} : { providerRequestId: requestId }),
    ...(reason === undefined ? {} : { providerReason: reason }),
  };
}

/**
 * What a log line may say about a failure (ADR 0014, D6): names, codes, identifiers and stack
 * frames. Never a message: a message, a cause's message, a query and its parameters, and the
 * PostgreSQL `detail`, `where` and `hint` fields can each carry case or customer text.
 */
export function describeFailure(error: unknown): FailureFields {
  if (!(error instanceof Error)) return { errorName: 'NonError' };
  const chain = causesOf(error);
  const coded = chain.findLast((link) => identifier((link as { code?: unknown }).code));
  const innermost = chain.at(-1);
  const fields = coded as { code?: unknown; constraint?: unknown; table?: unknown } | undefined;
  const causeName = innermost && innermost !== error ? nameOf(innermost) : undefined;
  const errorCode = identifier(fields?.code);
  const constraint = identifier(fields?.constraint);
  const table = identifier(fields?.table);
  const issueCodes = issueCodesOf(chain);
  const stack = framesOf(error);
  return {
    errorName: nameOf(error),
    ...(causeName === undefined ? {} : { causeName }),
    ...(errorCode === undefined ? {} : { errorCode }),
    ...(constraint === undefined ? {} : { constraint }),
    ...(table === undefined ? {} : { table }),
    ...(issueCodes === undefined ? {} : { issueCodes }),
    ...providerFieldsOf(chain),
    ...(stack === undefined ? {} : { stack }),
  };
}

export function generateRequestId(req: Pick<IncomingMessage, 'headers'>): string {
  const inbound = req.headers[REQUEST_ID_HEADER];
  return typeof inbound === 'string' && SAFE_REQUEST_ID.test(inbound) ? inbound : randomUUID();
}
