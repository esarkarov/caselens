import type { Metadata } from 'next';
import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main
      id="content"
      tabIndex={-1}
      className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-16 outline-none"
    >
      <h1 className="text-page-title">Page not found</h1>
      <p className="text-body text-ink2">There is nothing at this address.</p>
      <p>
        <Link className={`text-body font-medium text-accent underline ${FOCUS_RING}`} href="/">
          Go to the home page
        </Link>
      </p>
    </main>
  );
}
