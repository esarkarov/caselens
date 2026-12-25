import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CaseList } from '@/features/cases';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Cases' };

export default function CasesPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-3xl`}>
      <h1 className="text-page-title">Cases</h1>
      <Suspense fallback={<p className="text-body text-ink2">Loading cases…</p>}>
        <CaseList />
      </Suspense>
    </main>
  );
}
