import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';

import { Providers } from '@/shared/lib/providers';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'CaseLens', template: '%s · CaseLens' },
  description: 'Agentic case-resolution workspace for support teams.',
  robots: { index: false, follow: false },
};

/** Per request: Next.js stamps the nonce of the proxy's policy only on a page it renders then. */
export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  await connection();
  return (
    <html lang="en">
      <body className="bg-white text-slate-900 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
