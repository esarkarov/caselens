import { createHmac, randomBytes, randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { createCsrfTokens } from './csrf';

const secret = randomBytes(32).toString('base64url');
const LOCAL = 'http://127.0.0.1:3000';
const HTTPS = 'https://caselens.example';
const HOUR_MS = 60 * 60 * 1000;

const sessionEndingIn = (ms: number, now: number) => ({
  id: randomUUID(),
  expiresAt: new Date(now + ms),
});

describe('createCsrfTokens', () => {
  const tokens = createCsrfTokens({ secret, appBaseUrl: LOCAL });

  it('issues a fresh random token each time, valid for its own session only', () => {
    const sessionId = randomUUID();
    const first = tokens.issue(sessionId);
    const second = tokens.issue(sessionId);
    expect(first).not.toBe(second);
    expect(tokens.isValid(sessionId, first)).toBe(true);
    expect(tokens.isValid(sessionId, second)).toBe(true);
    expect(tokens.isValid(randomUUID(), first)).toBe(false);
  });

  it('holds neither the session id nor anything else of the session', () => {
    const sessionId = randomUUID();
    const token = tokens.issue(sessionId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/);
    expect(token).not.toContain(sessionId);
    expect(token).not.toContain(Buffer.from(sessionId).toString('base64url'));
  });

  it('refuses a token signed with the auth secret itself: the key is derived for this use', () => {
    const sessionId = randomUUID();
    const random = randomBytes(32).toString('base64url');
    const signedWithSecret = createHmac('sha256', secret)
      .update(random)
      .update('.')
      .update(sessionId)
      .digest('base64url');
    expect(tokens.isValid(sessionId, `${random}.${signedWithSecret}`)).toBe(false);
  });

  it('refuses a token of another secret, a changed part, or another shape', () => {
    const sessionId = randomUUID();
    const token = tokens.issue(sessionId);
    const other = createCsrfTokens({
      secret: randomBytes(32).toString('base64url'),
      appBaseUrl: LOCAL,
    });
    expect(other.isValid(sessionId, token)).toBe(false);
    const [random = '', mac = ''] = token.split('.');
    const flipped = `${random.startsWith('A') ? 'B' : 'A'}${random.slice(1)}`;
    expect(tokens.isValid(sessionId, `${flipped}.${mac}`)).toBe(false);
    for (const shape of ['', random, `${token}.x`, `${random}.${mac}=`, ` ${token}`]) {
      expect(tokens.isValid(sessionId, shape), shape).toBe(false);
    }
  });

  it('sets a cookie the page can read, unprefixed and not Secure on a local http base', () => {
    const now = Date.now();
    const session = sessionEndingIn(HOUR_MS, now);
    const token = tokens.issue(session.id);
    const cookie = tokens.setCookie(token, session, now);
    expect(tokens.cookieName).toBe('caselens-csrf');
    expect(cookie).toBe(`caselens-csrf=${token}; Max-Age=3600; Path=/; SameSite=Lax`);
    expect(cookie).not.toMatch(/HttpOnly|Domain|Secure/i);
    expect(tokens.clearCookie()).toBe('caselens-csrf=; Max-Age=0; Path=/; SameSite=Lax');
  });

  it('sets a __Host- cookie that is Secure, on / and without Domain, with an https base', () => {
    const secure = createCsrfTokens({ secret, appBaseUrl: HTTPS });
    const now = Date.now();
    const session = sessionEndingIn(HOUR_MS + 999, now);
    const token = secure.issue(session.id);
    expect(secure.cookieName).toBe('__Host-caselens-csrf');
    expect(secure.setCookie(token, session, now)).toBe(
      `__Host-caselens-csrf=${token}; Max-Age=3600; Path=/; SameSite=Lax; Secure`,
    );
    expect(secure.setCookie(token, session, now)).not.toMatch(/HttpOnly|Domain/i);
    expect(secure.clearCookie()).toBe(
      '__Host-caselens-csrf=; Max-Age=0; Path=/; SameSite=Lax; Secure',
    );
  });

  it('ends the cookie when the session ends, and never gives a negative lifetime', () => {
    const now = Date.now();
    const ended = sessionEndingIn(-HOUR_MS, now);
    expect(tokens.setCookie('t', ended, now)).toContain('Max-Age=0;');
  });

  it('reads only the cookie name of its own base', () => {
    const secure = createCsrfTokens({ secret, appBaseUrl: HTTPS });
    const header = 'a=1; caselens-csrf=plain; __Host-caselens-csrf=prefixed; b=2';
    expect(tokens.cookieOf(header)).toBe('plain');
    expect(secure.cookieOf(header)).toBe('prefixed');
    expect(secure.cookieOf('caselens-csrf=plain')).toBeNull();
    expect(tokens.cookieOf('xcaselens-csrf=other')).toBeNull();
    expect(tokens.cookieOf(undefined)).toBeNull();
  });
});
