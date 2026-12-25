import type { Metadata } from 'next';

import { MemberSettings } from '@/features/settings';
import { PAGE_FRAME } from '@/shared/ui/page-frame';

export const metadata: Metadata = { title: 'Settings' };

export default function SettingsPage() {
  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
      <h1 className="text-page-title">Settings</h1>
      <MemberSettings />
    </main>
  );
}
