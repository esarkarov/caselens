import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { PRODUCT_TITLE, documentTitle } from '@/shared/lib/document-title';
import { Providers } from '@/shared/lib/providers';
import { THEME_COOKIE, explicitTheme } from '@/shared/lib/theme';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { mono, sans } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: { default: PRODUCT_TITLE, template: documentTitle('%s') },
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
        <a
          href="#content"
          className={`sr-only z-60 rounded-control border-[1.5px] border-accent bg-sheet px-4 py-2 font-semibold text-accent focus:not-sr-only focus:fixed focus:top-3 focus:left-3 ${FOCUS_RING}`}
        >
          Skip to content
        </a>
        <Providers theme={theme}>{children}</Providers>
      </body>
    </html>
  );
}
