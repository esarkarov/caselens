import type { Metadata } from 'next';

import { ApprovalQueue } from '@/features/approvals';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Approvals' };

export default function ApprovalsPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-4xl`}>
      <h1 className="text-page-title">Approvals</h1>
      <ApprovalQueue />
    </main>
  );
}
