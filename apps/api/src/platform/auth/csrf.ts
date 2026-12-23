import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';

import type { FastifyRequest } from 'fastify';

import { requestNotVerified, type RequestNotVerifiedError } from '../errors';
import { createRefusalLog, type RefusalLog } from '../logging';

export const CSRF_HEADER = 'x-csrf-token';

const COOKIE_NAME = 'caselens-csrf';
const SECURE_COOKIE_NAME = `__Host-${COOKIE_NAME}`;
const KEY_LABEL = 'caselens csrf token v1';
const KEY_BYTES = 32;
const RANDOM_BYTES = 32;
const TOKEN = /^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/;

/** What a token is bound to: the session's id, and its end for the cookie's lifetime. */
export interface TokenSession {
  readonly id: string;
  readonly expiresAt: Date;
}

export interface CsrfTokens {
  /** `__Host-caselens-csrf` with an `https` base, `caselens-csrf` on local `http`. */
  readonly cookieName: string;
  issue(sessionId: string): string;
  isValid(sessionId: string, token: string): boolean;
  /** The token cookie of a `Cookie` header; another name is not read. */
  cookieOf(cookieHeader: string | undefined): string | null;
  /** Readable by the page and gone when the session ends. */
  setCookie(token: string, session: TokenSession, now?: number): string;
  clearCookie(): string;
}

export interface CsrfOptions {
  readonly secret: string;
  readonly appBaseUrl: string;
}

const macOf = (key: Buffer, random: string, sessionId: string): string =>
  createHmac('sha256', key).update(random).update('.').update(sessionId).digest('base64url');

const sameText = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * A signed double-submit token (ADR 0014, D1): a random part and an HMAC over it and the session
 * id, under a key derived from the auth secret for this use only. It holds nothing of the user.
 */
export function createCsrfTokens({ secret, appBaseUrl }: CsrfOptions): CsrfTokens {
  const key = Buffer.from(hkdfSync('sha256', secret, '', KEY_LABEL, KEY_BYTES));
  const secure = new URL(appBaseUrl).protocol === 'https:';
  const cookieName = secure ? SECURE_COOKIE_NAME : COOKIE_NAME;
  const attributes = `Path=/; SameSite=Lax${secure ? '; Secure' : ''}`;

  return {
    cookieName,

    issue(sessionId) {
      const random = randomBytes(RANDOM_BYTES).toString('base64url');
      return `${random}.${macOf(key, random, sessionId)}`;
    },

    isValid(sessionId, token) {
      if (!TOKEN.test(token)) return false;
      const [random = '', mac = ''] = token.split('.');
      return sameText(mac, macOf(key, random, sessionId));
    },

    cookieOf(cookieHeader) {
      for (const pair of (cookieHeader ?? '').split(';')) {
        const at = pair.indexOf('=');
        if (at !== -1 && pair.slice(0, at).trim() === cookieName) return pair.slice(at + 1).trim();
      }
      return null;
    },

    setCookie(token, session, now = Date.now()) {
      const maxAge = Math.max(0, Math.floor((session.expiresAt.getTime() - now) / 1000));
      return `${cookieName}=${token}; Max-Age=${String(maxAge)}; ${attributes}`;
    },

    clearCookie() {
      return `${cookieName}=; Max-Age=0; ${attributes}`;
    },
  };
}

type Verdict = 'verified' | 'missing' | 'mismatch' | 'invalid';

function verdictOf(tokens: CsrfTokens, request: FastifyRequest, sessionId: string): Verdict {
  const header = request.headers[CSRF_HEADER];
  const cookie = tokens.cookieOf(request.headers.cookie);
  if (typeof header !== 'string' || cookie === null) return 'missing';
  if (!TOKEN.test(header) || !TOKEN.test(cookie) || !sameText(header, cookie)) return 'mismatch';
  return tokens.isValid(sessionId, header) ? 'verified' : 'invalid';
}

/** A `403` that does not say which part failed, or `null`; the log line names it, never a value. */
export type CsrfCheck = (
  request: FastifyRequest,
  sessionId: string,
) => RequestNotVerifiedError | null;

export function createCsrfCheck(
  tokens: CsrfTokens,
  refusals: RefusalLog = createRefusalLog(),
): CsrfCheck {
  return (request, sessionId) => {
    const verdict = verdictOf(tokens, request, sessionId);
    if (verdict === 'verified') return null;
    refusals(
      request.log,
      {
        route: `${request.method} ${request.routeOptions.url ?? ''}`,
        reason: verdict,
        ...(request.principal ? { userId: request.principal.userId } : {}),
      },
      'csrf token refused a request',
    );
    return requestNotVerified();
  };
}

/** Whether the request already carries a token cookie that is valid for the session. */
export const hasValidCookie = (
  tokens: CsrfTokens,
  request: FastifyRequest,
  sessionId: string,
): boolean => {
  const cookie = tokens.cookieOf(request.headers.cookie);
  return cookie !== null && tokens.isValid(sessionId, cookie);
};
