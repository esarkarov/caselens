import { HealthResponse, MeResponse, ReadyResponse } from '@caselens/contracts';
import type { FastifyPluginCallback, onRequestHookHandler } from 'fastify';

import { principalOf, type AuthPort } from '../auth';
import { forbidden, serviceUnavailable, unauthenticated } from '../errors';
import { describeFailure } from '../logging';

export { decodeCursor, encodeCursor, parseInput, type InputPart } from './validation';

export const API_PREFIX = '/api/v1';

const READINESS_TIMEOUT_MS = 2_000;

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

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

export interface HealthRoutesOptions {
  checkDatabase: () => Promise<void>;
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
  app.get('/healthz', () => HealthResponse.parse({ status: 'ok' }));

  app.get('/readyz', async (request) => {
    try {
      await withTimeout(options.checkDatabase(), READINESS_TIMEOUT_MS);
    } catch (err) {
      request.log.warn(describeFailure(err), 'readiness check failed');
      throw serviceUnavailable('Database is not reachable');
    }
    return ReadyResponse.parse({ status: 'ready' });
  });

  done();
};

export interface MeRoutesOptions {
  auth: AuthPort;
}

export const meRoutes: FastifyPluginCallback<MeRoutesOptions> = (app, options, done) => {
  app.get('/me', async (request) => {
    const principal = principalOf(request);
    const organization = await options.auth.getOrganization(principal.organizationId);
    if (!organization) throw unauthenticated();
    return MeResponse.parse({ principal, organization });
  });
  done();
};
