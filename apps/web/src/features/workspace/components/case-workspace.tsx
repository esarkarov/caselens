'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { useCase } from '@/features/cases';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';

import { sessionQuery, snapshotQuery } from '../queries';
import { Investigation } from './investigation';

export function CaseWorkspace({ caseId }: Readonly<{ caseId: string }>) {
  const found = useCase(caseId);
  const session = useQuery(sessionQuery(caseId));
  const sessionId = session.data?.session.id;
  const snapshot = useQuery({
    ...snapshotQuery(sessionId ?? ''),
    enabled: sessionId !== undefined,
  });
  // A failed background refresh keeps what is on screen; the stream reports its own state.
  const error = found.error ?? session.error ?? (snapshot.data ? null : snapshot.error);

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-8">
      <nav aria-label="Case" className="flex gap-4 text-body">
        <Link className={`text-accent underline ${FOCUS_RING}`} href="/cases">
          All cases
        </Link>
        {found.data ? (
          <Link className={`text-accent underline ${FOCUS_RING}`} href={`/cases/${caseId}/log`}>
            Log and replay
          </Link>
        ) : null}
      </nav>
      <h1 className="text-case-title">
        {found.data ? `${found.data.externalRef}: ${found.data.subject}` : 'Case'}
      </h1>
      {error ? (
        <RequestProblem error={error} />
      ) : sessionId !== undefined && snapshot.data ? (
        <Investigation key={sessionId} sessionId={sessionId} snapshot={snapshot.data} />
      ) : (
        <p className="text-body text-ink2">Loading the case…</p>
      )}
    </main>
  );
}
