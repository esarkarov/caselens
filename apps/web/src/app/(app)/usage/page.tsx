import type { Metadata } from 'next';

import { UsageReport } from '@/features/usage';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Usage' };

export default function UsagePage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
      <h1 className="text-page-title">Usage</h1>
      <UsageReport />
    </main>
  );
}
