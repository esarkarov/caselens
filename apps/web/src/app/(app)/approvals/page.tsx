import type { Metadata } from 'next';

import { ApprovalQueue } from '@/features/approvals';

export const metadata: Metadata = { title: 'Approvals' };

export default function ApprovalsPage() {
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Approvals</h1>
      <ApprovalQueue />
    </main>
  );
}
