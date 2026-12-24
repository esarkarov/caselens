import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center gap-6 px-6 py-16">
      <p className="text-label font-semibold text-accent">CaseLens</p>
      <h1 className="text-page-title">Agentic case resolution for support teams</h1>
      <p className="text-lead text-ink2">
        The agent proposes. A human approves. The server executes.
      </p>
      <p>
        <Link className={`text-body font-medium text-accent underline ${FOCUS_RING}`} href="/cases">
          Open the case list
        </Link>
      </p>
    </main>
  );
}
