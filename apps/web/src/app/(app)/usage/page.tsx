import type { Metadata } from 'next';

import { UsageReport } from '@/features/usage';

export const metadata: Metadata = { title: 'Usage' };

export default function UsagePage() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Usage</h1>
      <UsageReport />
    </main>
  );
}
