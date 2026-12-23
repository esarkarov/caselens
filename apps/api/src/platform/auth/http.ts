import { createHmac, randomBytes } from 'node:crypto';

import { MeResponse, type Principal } from '@caselens/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import type { FastifyPluginCallback, FastifyRequest, onRequestAsyncHookHandler } from 'fastify';

import { unauthenticated } from '../errors';
import { describeFailure } from '../logging';
import type { LimitCharge, RateLimiter } from '../rate-limit';
import { AUTH_BASE_PATH, type AuthModule, type AuthPort } from './better-auth';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
  }
}

/** What a sign-in audit row holds: who, in which organization, and the request. */
export interface SignIn {
  readonly userId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export interface AuthRoutesOptions {
  auth: Pick<AuthModule, 'handler'> & { port: Pick<AuthPort, 'resolvePrincipal'> };
  appBaseUrl: string;
  limiter: RateLimiter;
  recordSignIn: (signIn: SignIn) => Promise<void>;
}

/** The new session's cookies as a request would send them back. */
const cookieHeaderOf = (cookies: readonly string[]): string =>
  cookies.map((cookie) => cookie.split(';')[0] ?? '').join('; ');

const SIGN_IN = '/sign-in/email';

const AUTH_ENDPOINTS = [
  { endpoint: SIGN_IN, rateLimit: 'signIn' },
  {
    endpoint: '/sign-out',
    rateLimit: { exempt: "ends the caller's own session and does no other work" },
  },
] as const;

/** Better Auth looks an email up in lower case; trimming as well can only merge more attempts. */
function emailOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('email' in body)) return null;
  return typeof body.email === 'string' ? body.email.trim().toLowerCase() : null;
}

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (app, options, done) => {
  const { limiter } = options;
  // A counter key is an HMAC of the email under a key made at start, as the counts are per process.
  const emailKeySecret = randomBytes(32);
  const emailKey = (email: string) =>
    createHmac('sha256', emailKeySecret).update(email).digest('base64url');

  /** Taken before the password is checked, so parallel attempts cannot pass the limit together. */
  const reserve = (request: FastifyRequest) => {
    const email = emailOf(request.body);
    const charges: LimitCharge[] = [{ limit: 'signInAttemptsMinute', key: 'all' }];
    if (email !== null) {
      charges.push({ limit: 'signInFailuresPerEmailMinute', key: emailKey(email) });
    }
    return limiter.take(request, charges);
  };

  /**
   * Reads the organization the way every later request does, from the new session. A user with no
   * organization or with several has none in the session, so no row is written. A failed write
   * does not undo the sign-in (ADR 0014, D3).
   */
  const audit = async (request: FastifyRequest, cookies: readonly string[]) => {
    try {
      const principal = await options.auth.port.resolvePrincipal({
        headers: { cookie: cookieHeaderOf(cookies) },
      });
      if (!principal) {
        request.log.warn('sign-in audit skipped: the session has no organization');
        return;
      }
      await options.recordSignIn({
        userId: principal.userId,
        organizationId: principal.organizationId,
        requestId: request.id,
      });
    } catch (error) {
      request.log.error(describeFailure(error), 'sign-in audit failed');
    }
  };

  for (const { endpoint, rateLimit } of AUTH_ENDPOINTS) {
    const path = `${AUTH_BASE_PATH}${endpoint}`;
    app.post(path, { config: { rateLimit } }, async (request, reply) => {
      const receipt = endpoint === SIGN_IN ? await reserve(request) : null;
      const response = await options.auth.handler(
        new Request(new URL(path, options.appBaseUrl), {
          method: 'POST',
          headers: fromNodeHeaders(request.headers),
          ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        }),
      );
      if (receipt && response.ok) await limiter.giveBack(receipt, ['signInFailuresPerEmailMinute']);
      const cookies = response.headers.getSetCookie();
      if (endpoint === SIGN_IN) {
        if (response.ok) await audit(request, cookies);
        else request.log.info({ status: response.status }, 'sign-in failed');
      }
      void reply.status(response.status);
      response.headers.forEach((value, key) => {
        if (key !== 'set-cookie') void reply.header(key, value);
      });
      if (cookies.length > 0) void reply.header('set-cookie', cookies);
      return reply.send(response.body ? await response.text() : null);
    });
  }
  done();
};

export function authenticate(port: AuthPort): onRequestAsyncHookHandler {
  return async (request, reply) => {
    const principal = await port.resolvePrincipal(request);
    if (!principal) throw unauthenticated();
    request.principal = principal;
    request.log = request.log.child({ organizationId: principal.organizationId });
    reply.log = request.log;
  };
}

export function principalOf(request: FastifyRequest): Principal {
  if (!request.principal) throw unauthenticated();
  return request.principal;
}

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
