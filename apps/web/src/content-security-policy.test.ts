import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import nextConfig from '../next.config';
import {
  POLICY_HEADER,
  contentSecurityPolicy,
  createDocumentProxy,
  newNonce,
} from './content-security-policy';

const productionPolicy = (nonce: string) =>
  [
    "default-src 'self'",
    `script-src 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "connect-src 'self'",
    "img-src 'none'",
    "font-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

const DOCUMENT = 'http://127.0.0.1:3000/cases';

describe('the page policy', () => {
  it('allows scripts only by nonce in production, and nothing inline or evaluated', () => {
    const nonce = newNonce();
    const policy = contentSecurityPolicy(nonce, false);

    expect(policy).toBe(productionPolicy(nonce));
    expect(policy).not.toMatch(/unsafe-|\*|data:|blob:|ws:/);
  });

  it('adds only what next dev needs under next dev', () => {
    const nonce = newNonce();

    expect(contentSecurityPolicy(nonce, true)).toBe(
      productionPolicy(nonce)
        .replace("'strict-dynamic'", "'strict-dynamic' 'unsafe-eval'")
        .replace(`style-src 'self' 'nonce-${nonce}'`, "style-src 'self' 'unsafe-inline'")
        .replace("font-src 'none'", "font-src 'self'"),
    );
  });

  it('makes a new nonce of 16 random bytes each time', () => {
    const nonces = new Set(Array.from({ length: 1000 }, newNonce));

    expect(nonces.size).toBe(1000);
    for (const nonce of nonces) expect(atob(nonce)).toHaveLength(16);
  });
});

describe('the document proxy', () => {
  const policyOf = (headers: Headers) => headers.get(POLICY_HEADER) ?? '';

  it('enforces the policy on the response and hands the same one to the render', () => {
    const response = createDocumentProxy(false)(new NextRequest(DOCUMENT));
    const policy = policyOf(response.headers);

    expect(POLICY_HEADER).toBe('Content-Security-Policy');
    expect(policy).toBe(productionPolicy(/'nonce-([^']+)'/.exec(policy)?.[1] ?? 'missing'));
    expect(response.headers.get(`x-middleware-request-${POLICY_HEADER.toLowerCase()}`)).toBe(
      policy,
    );
    expect(response.headers.get('content-security-policy-report-only')).toBeNull();
  });

  it('uses a new nonce for every request', () => {
    const proxy = createDocumentProxy(false);
    const policies = new Set(
      Array.from({ length: 50 }, () => policyOf(proxy(new NextRequest(DOCUMENT)).headers)),
    );

    expect(policies.size).toBe(50);
  });

  it('never lets a policy sent by the client choose the nonce', () => {
    const chosen = `'nonce-${newNonce()}'`;
    const response = createDocumentProxy(false)(
      new NextRequest(DOCUMENT, {
        headers: {
          'content-security-policy': `script-src ${chosen}`,
          'content-security-policy-report-only': `script-src ${chosen}`,
        },
      }),
    );
    const handedOn = response.headers.get('x-middleware-override-headers')?.split(',') ?? [];

    expect(handedOn).toContain('content-security-policy');
    expect(handedOn).not.toContain('content-security-policy-report-only');
    expect(response.headers.get('x-middleware-request-content-security-policy')).not.toContain(
      chosen,
    );
  });

  it('sets headers only: no redirect, rewrite or body', async () => {
    const response = createDocumentProxy(false)(new NextRequest(DOCUMENT));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(await response.text()).toBe('');
  });
});

describe('next.config', () => {
  it.each([
    [PHASE_DEVELOPMENT_SERVER, true],
    [PHASE_PRODUCTION_BUILD, false],
    [PHASE_PRODUCTION_SERVER, false],
  ])('in %s gives the proxy the development additions: %s', (phase, development) => {
    expect(nextConfig(phase).compiler?.defineServer).toEqual({
      CASELENS_DEVELOPMENT_SERVER: development,
    });
  });

  it('sends the fixed headers everywhere but /api, which the API answers itself', async () => {
    const rules = (await nextConfig(PHASE_PRODUCTION_BUILD).headers?.()) ?? [];
    const source = new RegExp(`^${rules[0]?.source.replace('/(', '/').slice(0, -1) ?? ''}$`);

    expect(rules).toHaveLength(1);
    expect(rules[0]?.headers.map(({ key }) => key)).toEqual([
      'X-Content-Type-Options',
      'Referrer-Policy',
      'X-Frame-Options',
      'Permissions-Policy',
    ]);
    for (const path of [
      '/',
      '/sign-in',
      '/cases/x/log',
      '/_next/static/chunks/a.js',
      '/robots.txt',
    ]) {
      expect(source.test(path), path).toBe(true);
    }
    expect(source.test('/api/v1/healthz')).toBe(false);
  });
});
