import Link from 'next/link';
import type { ReactNode } from 'react';

import { SessionBoundary, SignOutButton } from '@/features/auth';
import { AppNavigation } from '@/features/navigation';

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <SessionBoundary>
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link className="text-sm font-semibold tracking-widest text-teal-800 uppercase" href="/">
            CaseLens
          </Link>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <AppNavigation />
            <SignOutButton />
          </div>
        </div>
      </header>
      {children}
    </SessionBoundary>
  );
}
