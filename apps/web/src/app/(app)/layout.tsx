import { cookies } from 'next/headers';
import type { ReactNode } from 'react';

import { AccountMenu, SessionBoundary, SignOutProvider } from '@/features/auth';
import { AppShell, SIDEBAR_COOKIE, sidebarChoice } from '@/features/navigation';

/**
 * The sidebar cookie is a display preference: only `expanded` or `rail` reaches the page, as an
 * attribute. Everything of the shell sits inside the session boundary, so an ended session takes
 * the person's role and organization off the screen with the rest.
 */
export default async function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  const choice = sidebarChoice((await cookies()).get(SIDEBAR_COOKIE)?.value);
  return (
    <SessionBoundary>
      <SignOutProvider>
        <AppShell initialChoice={choice} account={<AccountMenu />}>
          {children}
        </AppShell>
      </SignOutProvider>
    </SessionBoundary>
  );
}
