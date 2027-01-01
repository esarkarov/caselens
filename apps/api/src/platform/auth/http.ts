import { createHmac, randomBytes } from 'node:crypto';

import { MeResponse, type Principal } from '@caselens/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import type {
  FastifyPluginCallback,
  FastifyRequest,
  onRequestAsyncHookHandler,
  onRequestHookHandler,
} from 'fastify';

import { unauthenticated } from '../errors';
import { SAFE_METHODS } from '../http';
import { addLogFields, describeFailure } from '../logging';
import { shownMemberName } from '../member-name';
import type { LimitCharge, RateLimiter } from '../rate-limit';
import { AUTH_BASE_PATH, type AuthModule, type AuthPort, type AuthSession } from './better-auth';
import { hasValidCookie, type CsrfCheck, type CsrfTokens, type TokenSession } from './csrf';

declare module 'fastify' {
  interface FastifyRequest {
    principal: Principal | null;
    /**
     * The session `authenticate` resolved, which the CSRF token is bound to. The name is for the
     * person's own `/me` only and is never logged.
     */
    authSession: (TokenSession & Pick<AuthSession, 'userName'>) | null;
  }
}

/** What a sign-in audit row holds: who, in which organization, and the request. */
export interface SignIn {
  readonly userId: string;
  readonly organizationId: string;
  readonly requestId: string;
}

export interface AuthRoutesOptions {
  auth: Pick<AuthModule, 'handler' | 'csrf'> & { port: Pick<AuthPort, 'resolveSession'> };
  appBaseUrl: string;
  limiter: RateLimiter;
  checkToken: CsrfCheck;
  recordSignIn: (signIn: SignIn) => Promise<void>;
}

/** The new session's cookies as a request would send them back. */
const cookieHeaderOf = (cookies: readonly string[]): string =>
  cookies.map((cookie) => cookie.split(';')[0] ?? '').join('; ');

const SIGN_IN = '/sign-in/email';
const SIGN_OUT = '/sign-out';

const AUTH_ENDPOINTS = [
  { endpoint: SIGN_IN, rateLimit: 'signIn' },
  {
    endpoint: SIGN_OUT,
    rateLimit: { exempt: "ends the caller's own session and does no other work" },
  },
] as const;

/** Better Auth looks an email up in lower case; trimming as well can only merge more attempts. */
function emailOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null || !('email' in body)) return null;
  return typeof body.email === 'string' ? body.email.trim().toLowerCase() : null;
}

export const authRoutes: FastifyPluginCallback<AuthRoutesOptions> = (app, options, done) => {
  const { limiter, checkToken } = options;
  const { csrf } = options.auth;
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
   * Reads the new session the way every later request does, issues its CSRF token, and audits the
   * sign-in. A user with no organization or with several has none in the session, so no row is
   * written. A failure here does not undo the sign-in (ADR 0014, D1 and D3).
   */
  const afterSignIn = async (request: FastifyRequest, cookies: string[]) => {
    try {
      const session = await options.auth.port.resolveSession({
        headers: { cookie: cookieHeaderOf(cookies) },
      });
      if (session) cookies.push(csrf.setCookie(csrf.issue(session.id), session));
      const principal = session?.principal;
      if (!principal) {
        request.log.warn('sign-in audit skipped: the session has no organization');
        return;
      }
      addLogFields({ organizationId: principal.organizationId, userId: principal.userId });
      await options.recordSignIn({
        userId: principal.userId,
        organizationId: principal.organizationId,
        requestId: request.id,
      });
    } catch (error) {
      request.log.error(describeFailure(error), 'sign-in audit failed');
    }
  };

  /** Sign-out with a session needs its token; without one it reaches Better Auth as before. */
  const checkSignOutToken: onRequestAsyncHookHandler = async (request) => {
    const session = await options.auth.port.resolveSession(request);
    const refused = session ? checkToken(request, session.id) : null;
    if (refused) throw refused;
  };

  for (const { endpoint, rateLimit } of AUTH_ENDPOINTS) {
    const path = `${AUTH_BASE_PATH}${endpoint}`;
    const onRequest = endpoint === SIGN_OUT ? { onRequest: checkSignOutToken } : {};
    app.post(path, { config: { rateLimit }, ...onRequest }, async (request, reply) => {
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
        if (response.ok) await afterSignIn(request, cookies);
        else request.log.info({ status: response.status }, 'sign-in failed');
      } else {
        cookies.push(csrf.clearCookie());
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
  return async (request) => {
    const session = await port.resolveSession(request);
    const principal = session?.principal;
    if (!session || !principal) throw unauthenticated();
    request.principal = principal;
    request.authSession = {
      id: session.id,
      expiresAt: session.expiresAt,
      userName: session.userName,
    };
    addLogFields({ organizationId: principal.organizationId, userId: principal.userId });
  };
}

/**
 * Runs right after `authenticate` and before the limiter, so a forged request cannot use up its
 * victim's budget. Every mutating route behind `authenticate` gets it; none can opt out.
 */
export function requireCsrfToken(checkToken: CsrfCheck): onRequestHookHandler {
  return (request, _reply, done) => {
    if (SAFE_METHODS.has(request.method)) {
      done();
      return;
    }
    const session = request.authSession;
    done((session ? checkToken(request, session.id) : unauthenticated()) ?? undefined);
  };
}

export function principalOf(request: FastifyRequest): Principal {
  if (!request.principal) throw unauthenticated();
  return request.principal;
}

export interface MeRoutesOptions {
  auth: AuthPort;
  csrf: CsrfTokens;
}

/** `GET /me` also gives a session without a valid token cookie one, so no signed-in page breaks. */
export const meRoutes: FastifyPluginCallback<MeRoutesOptions> = (app, options, done) => {
  const { csrf } = options;
  app.get('/me', async (request, reply) => {
    const principal = principalOf(request);
    const organization = await options.auth.getOrganization(principal.organizationId);
    if (!organization) throw unauthenticated();
    const session = request.authSession;
    if (session && !hasValidCookie(csrf, request, session.id)) {
      void reply.header('set-cookie', csrf.setCookie(csrf.issue(session.id), session));
    }
    const name = shownMemberName(session?.userName?.trim() ?? '');
    return MeResponse.parse({ principal, organization, ...(name === '' ? {} : { name }) });
  });
  done();
};
