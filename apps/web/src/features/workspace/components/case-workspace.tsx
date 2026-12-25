'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';

import { useCase } from '@/features/cases';
import { CaseBreadcrumb, usePageReference } from '@/features/navigation';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { PAGE_FRAME } from '@/shared/ui/page-frame';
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
  const reference = found.data?.externalRef ?? null;
  usePageReference(reference, reference);

  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <CaseBreadcrumb caseId={caseId} reference={reference} onCasePage />
        {found.data ? (
          <nav aria-label="Case" className="flex gap-4 text-body">
            <Link className={`text-accent underline ${FOCUS_RING}`} href={`/cases/${caseId}/log`}>
              Log and replay
            </Link>
          </nav>
        ) : null}
      </div>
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
