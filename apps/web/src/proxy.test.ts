import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { POLICY_HEADER } from './content-security-policy';
import { config, proxy } from './proxy';

/** The matcher as Next.js reads it: a path pattern anchored at both ends. */
const matches = (path: string) =>
  config.matcher.some(({ source }) => new RegExp(`^${source}$`).test(path));

describe('the proxy', () => {
  it.each(['/', '/sign-in', '/cases', '/cases/x', '/cases/x/log', '/no-such-page'])(
    'runs for the document %s',
    (path) => {
      expect(matches(path)).toBe(true);
    },
  );

  it.each([
    '/api/v1/healthz',
    '/api/v1/sessions/x/events',
    '/_next/static/chunks/a.js',
    '/_next/image',
    '/favicon.ico',
    '/robots.txt',
  ])('never runs for %s', (path) => {
    expect(matches(path)).toBe(false);
  });

  it('skips prefetches', () => {
    expect(config.matcher[0]?.missing).toEqual([
      { type: 'header', key: 'next-router-prefetch' },
      { type: 'header', key: 'purpose', value: 'prefetch' },
    ]);
  });

  it('sends the production policy when built for production', () => {
    const policy = proxy(new NextRequest('http://127.0.0.1:3000/cases')).headers.get(POLICY_HEADER);

    expect(policy).toMatch(/script-src 'nonce-[^']+' 'strict-dynamic';/);
    expect(policy).not.toContain('unsafe');
  });
});
