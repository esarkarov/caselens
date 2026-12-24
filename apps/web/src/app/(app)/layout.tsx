import Link from 'next/link';
import type { ReactNode } from 'react';

import { SessionBoundary, SignOutButton } from '@/features/auth';
import { AppNavigation } from '@/features/navigation';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { ThemeChoice } from '@/shared/ui/theme-choice';

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <SessionBoundary>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link className={`text-label font-semibold text-accent ${FOCUS_RING}`} href="/">
            CaseLens
          </Link>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <AppNavigation />
            <ThemeChoice />
            <SignOutButton />
          </div>
        </div>
      </header>
      {children}
    </SessionBoundary>
  );
}
