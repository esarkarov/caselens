import type { Metadata } from 'next';

import { OrganizationAudit } from '@/features/audit';

export const metadata: Metadata = { title: 'Audit log' };

export default function AuditPage() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <OrganizationAudit />
    </main>
  );
}
