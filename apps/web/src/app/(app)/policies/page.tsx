import type { Metadata } from 'next';

import { PolicyList } from '@/features/policies';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Policies' };

export default function PoliciesPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-5xl`}>
      <h1 className="text-page-title">Policies</h1>
      <PolicyList />
    </main>
  );
}
