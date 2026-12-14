import type { Metadata } from 'next';

import { CaseLog } from '@/features/audit';

export const metadata: Metadata = { title: 'Log and replay' };

export default async function CaseLogPage({
  params,
}: Readonly<{ params: Promise<{ caseId: string }> }>) {
  const { caseId } = await params;
  return <CaseLog caseId={caseId} />;
}
