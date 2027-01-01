import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AuditLoading, OrganizationAudit } from '@/features/audit';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Audit log' };

export default function AuditPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
      <h1 className="text-page-title">Audit log</h1>
      <Suspense fallback={<AuditLoading />}>
        <OrganizationAudit />
      </Suspense>
    </main>
  );
}
