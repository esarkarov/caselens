import type { Metadata } from 'next';

import { CaseWorkspace } from '@/features/workspace';

export const metadata: Metadata = { title: 'Case' };

export default async function CasePage({
  params,
}: Readonly<{ params: Promise<{ caseId: string }> }>) {
  const { caseId } = await params;
  return <CaseWorkspace caseId={caseId} />;
}
