import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { Providers } from '@/shared/lib/providers';
import { THEME_COOKIE, explicitTheme } from '@/shared/lib/theme';

import { mono, sans } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'CaseLens', template: '%s · CaseLens' },
  description: 'Agentic case-resolution workspace for support teams.',
  robots: { index: false, follow: false },
};

/**
 * Per request: Next.js stamps the nonce of the proxy's policy only on a page it renders then. The
 * theme cookie is a display preference; it only sets `data-theme`, and a value outside the fixed
 * list is never written into the page.
 */
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  await connection();
  const theme = explicitTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`} data-theme={theme ?? undefined}>
      <body className="antialiased">
        <Providers theme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
