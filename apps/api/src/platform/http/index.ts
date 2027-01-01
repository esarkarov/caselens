import { HealthResponse, ReadyResponse } from '@caselens/contracts';
import type { FastifyPluginCallback, onRequestHookHandler } from 'fastify';

import { forbidden, serviceUnavailable } from '../errors';
import { describeFailure } from '../logging';

export { decodeCursor, encodeCursor, parseInput, type InputPart } from './validation';

export const API_PREFIX = '/api/v1';

const READINESS_TIMEOUT_MS = 2_000;

export const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * On every answer, errors included. The event stream copies them and then sets its own
 * `cache-control`, which wins.
 */
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'cache-control': 'no-store',
} as const;

/** Every route under it, the auth mount included, wherever it is registered. */
const ORIGIN_CHECKED_PATHS = '/api/';

export function requireAllowedOrigin(allowedOrigin: string): onRequestHookHandler {
  return (request, _reply, done) => {
    if (
      SAFE_METHODS.has(request.method) ||
      !request.routeOptions.url?.startsWith(ORIGIN_CHECKED_PATHS) ||
      request.headers.origin === allowedOrigin
    ) {
      done();
      return;
    }
    done(forbidden('Origin not allowed'));
  };
}

/**
 * How long the event feed may be down before the API is not ready. A lost connection is retried
 * within 5 seconds, each attempt taking at most 5 more, so a normal reconnect stays below it.
 */
export const EVENT_FEED_DOWN_LIMIT_MS = 15_000;

export interface HealthRoutesOptions {
  checkDatabase: () => Promise<void>;
  /** How long the event feed has been down; `0` while it listens. */
  eventFeedDownMs: () => number;
}

function withTimeout(check: Promise<void>, timeoutMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`readiness check timed out after ${String(timeoutMs)} ms`));
    }, timeoutMs);
  });
  return Promise.race([check, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

export const healthRoutes: FastifyPluginCallback<HealthRoutesOptions> = (app, options, done) => {
  const config = { probe: true };

  app.get('/healthz', { config }, () => HealthResponse.parse({ status: 'ok' }));

  app.get('/readyz', { config }, async (request) => {
    try {
      await withTimeout(options.checkDatabase(), READINESS_TIMEOUT_MS);
    } catch (err) {
      request.log.warn({ ...describeFailure(err), check: 'database' }, 'readiness check failed');
      throw serviceUnavailable('Database is not reachable');
    }
    const downMs = options.eventFeedDownMs();
    if (downMs > EVENT_FEED_DOWN_LIMIT_MS) {
      request.log.warn({ check: 'event-feed', downMs }, 'readiness check failed');
      throw serviceUnavailable('Event feed is not connected');
    }
    return ReadyResponse.parse({ status: 'ready' });
  });

  done();
};
