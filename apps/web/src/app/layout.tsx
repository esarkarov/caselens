import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import { Providers } from '../shared/lib/providers';

import './globals.css';

export const metadata: Metadata = {
  title: { default: 'CaseLens', template: '%s · CaseLens' },
  description: 'Agentic case-resolution workspace for support teams.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body className="bg-white text-slate-900 antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
