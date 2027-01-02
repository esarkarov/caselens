import type { ApiPath } from './api-path';
import { sendRequest } from './transport';

const SIGN_IN_PATH: ApiPath = '/auth/sign-in/email';

let tokenRequest: Promise<void> | null = null;

export async function getCsrfToken(path: ApiPath): Promise<string | null> {
  const token = readTokenCookie();
  if (token !== null || path === SIGN_IN_PATH) return token;

  tokenRequest ??= requestTokenCookie();
  await tokenRequest;
  return readTokenCookie();
}

async function requestTokenCookie(): Promise<void> {
  try {
    await sendRequest({ method: 'GET', path: '/me' });
  } catch {
    return;
  } finally {
    tokenRequest = null;
  }
}

function readTokenCookie(): string | null {
  const cookieName = getCookieName();
  for (const cookie of document.cookie.split(';')) {
    const separator = cookie.indexOf('=');
    if (separator === -1) continue;
    if (cookie.slice(0, separator).trim() === cookieName) return cookie.slice(separator + 1).trim();
  }
  return null;
}

function getCookieName(): string {
  const isSecure = globalThis.location.protocol === 'https:';
  return isSecure ? '__Host-caselens-csrf' : 'caselens-csrf';
}
