import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CaseList } from '@/features/cases';

export const metadata: Metadata = { title: 'Cases' };

export default function CasesPage() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Cases</h1>
      <Suspense fallback={<p className="text-sm text-slate-700">Loading cases…</p>}>
        <CaseList />
      </Suspense>
    </main>
  );
}
