import Link from 'next/link';
import type { ReactNode } from 'react';

import { AppNavigation } from '@/features/navigation';

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <>
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link className="text-sm font-semibold tracking-widest text-teal-800 uppercase" href="/">
            CaseLens
          </Link>
          <AppNavigation />
        </div>
      </header>
      {children}
    </>
  );
}
