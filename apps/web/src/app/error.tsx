'use client';

import Link from 'next/link';

import { Button } from '@/shared/ui/button';

/** Shows nothing of what was thrown: no message, digest, stack or payload. */
export default function ErrorPage({ retry }: Readonly<{ error: unknown; retry: () => void }>) {
  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 py-16">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-sm text-slate-700">
        This page could not be shown. Try again, or start over from the home page.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            retry();
          }}
        >
          Try again
        </Button>
        <Button variant="secondary" asChild>
          <Link href="/">Go to the home page</Link>
        </Button>
      </div>
    </main>
  );
}
