import type { Metadata } from 'next';
import { Suspense } from 'react';

import { CaseLog, CaseLogLoading } from '@/features/audit';

export const metadata: Metadata = { title: 'Log and replay' };

export default async function CaseLogPage({
  params,
}: Readonly<{ params: Promise<{ caseId: string }> }>) {
  const { caseId } = await params;
  return (
    <Suspense fallback={<CaseLogLoading />}>
      <CaseLog caseId={caseId} />
    </Suspense>
  );
}
