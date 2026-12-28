import type { Metadata } from 'next';
import { Suspense } from 'react';

import { ApprovalsForMe } from '@/features/approvals';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Approvals' };

export default function ApprovalsPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-[1160px]`}>
      <h1 className="text-page-title">Approvals</h1>
      <Suspense fallback={<p className="text-body text-ink2">Loading requests…</p>}>
        <ApprovalsForMe />
      </Suspense>
    </main>
  );
}
