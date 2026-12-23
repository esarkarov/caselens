import { createDocumentProxy } from './content-security-policy';

/** Set by `next.config.ts`: true under `next dev` only. */
declare const CASELENS_DEVELOPMENT_SERVER: boolean;

export const proxy = createDocumentProxy(CASELENS_DEVELOPMENT_SERVER);

export const config = {
  matcher: [
    {
      source: '/((?!api/|_next/static|_next/image|favicon.ico|robots.txt).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
