import type { Metadata } from 'next';

import { MemberSettings } from '@/features/settings';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <MemberSettings />
    </main>
  );
}
