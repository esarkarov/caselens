import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CaseList, CaseListLoading } from '@/features/cases';
import { cn } from '@/shared/ui/cn';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Cases' };

export default function CasesPage() {
  return (
    <main id="content" tabIndex={-1} className={cn(PAGE_FRAME, 'max-w-[1160px] gap-1')}>
      <h1 className="text-page-title">Cases</h1>
      <Suspense fallback={<CaseListLoading />}>
        <CaseList />
      </Suspense>
    </main>
  );
}
