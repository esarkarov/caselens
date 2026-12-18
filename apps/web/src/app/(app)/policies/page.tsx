import type { Metadata } from 'next';

import { PolicyList } from '@/features/policies';

export const metadata: Metadata = { title: 'Policies' };

export default function PoliciesPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Policies</h1>
      <PolicyList />
    </main>
  );
}
