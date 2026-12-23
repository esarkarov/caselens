import { NextResponse, type NextRequest } from 'next/server';

const NONCE_BYTES = 16;

export const POLICY_HEADER = 'Content-Security-Policy';

/** Next.js takes the nonce from either; one sent by the client must never choose it. */
const CLIENT_POLICY_HEADERS = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'];

/**
 * `next dev` only: React rebuilds server error stacks with `eval`, and the overlay styles inline and
 * loads its own fonts.
 */
function developmentAdditions(development: boolean) {
  return development
    ? { script: " 'unsafe-eval'", style: "'self' 'unsafe-inline'", font: "'self'" }
    : { script: '', style: null, font: "'none'" };
}

export function contentSecurityPolicy(nonce: string, development: boolean): string {
  const additions = developmentAdditions(development);
  return [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'${additions.script}`,
    `style-src ${additions.style ?? `'self' 'nonce-${nonce}'`}`,
    "connect-src 'self'",
    "img-src 'none'",
    `font-src ${additions.font}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));
}

/**
 * Sets the policy with a new nonce on the request, where Next.js reads it to stamp its own
 * scripts, and on the response. It reads nothing else and decides nothing.
 */
export function createDocumentProxy(development: boolean) {
  return (request: NextRequest): NextResponse => {
    const policy = contentSecurityPolicy(newNonce(), development);
    const headers = new Headers(request.headers);
    for (const name of CLIENT_POLICY_HEADERS) headers.delete(name);
    headers.set(POLICY_HEADER, policy);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set(POLICY_HEADER, policy);
    return response;
  };
}
