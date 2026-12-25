'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';

import { useCase } from '@/features/cases';
import { CaseBreadcrumb, usePageReference } from '@/features/navigation';
import { ApiError } from '@/shared/api-client';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';

import { CASE_STATUS_WORDS, CASE_TYPE_WORDS } from '../case-words';
import { sessionQuery, snapshotQuery } from '../queries';
import { CaseViewLoading } from './case-view';
import { Investigation } from './investigation';
import { FIRST_PANES, WorkspacePanes, type PaneChoice } from './workspace-panes';

/**
 * What to show instead of the case. A background refresh that fails keeps what is on screen, with
 * the text the person typed, unless the server now refuses the case to this person.
 */
function problemOf({ data, error }: { readonly data: unknown; readonly error: unknown }): unknown {
  const refused = error instanceof ApiError && (error.status === 403 || error.status === 404);
  return data === undefined || refused ? error : null;
}

/** The panes at their final size while the case is loading. */
function LoadingPanes({
  choice,
  onChoose,
}: Readonly<{ choice: PaneChoice; onChoose: (choice: PaneChoice) => void }>) {
  const loading = <p className="mt-3 text-ink2">Loading…</p>;
  return (
    <>
      <div className="border-b border-line px-6.5 pb-4 max-lg:px-4.5">
        <p className="text-body text-ink2">Loading…</p>
      </div>
      <WorkspacePanes
        choice={choice}
        onChoose={onChoose}
        caseView={<CaseViewLoading />}
        record={loading}
        activity={loading}
      />
    </>
  );
}

export function CaseWorkspace({ caseId }: Readonly<{ caseId: string }>) {
  const [firstPanes, setFirstPanes] = useState(FIRST_PANES);
  const found = useCase(caseId);
  const session = useQuery(sessionQuery(caseId));
  const sessionId = session.data?.session.id;
  const snapshot = useQuery({
    ...snapshotQuery(sessionId ?? ''),
    enabled: sessionId !== undefined,
  });
  // The stream reports its own state, so a snapshot that was read once stays.
  const error = problemOf(found) ?? problemOf(session) ?? (snapshot.data ? null : snapshot.error);
  const caseRecord = error ? undefined : found.data;
  const reference = caseRecord?.externalRef ?? null;
  usePageReference(reference, reference);

  return (
    <main
      id="content"
      tabIndex={-1}
      className="flex min-h-[calc(100dvh-3.5rem)] flex-col outline-none lg:min-h-dvh"
    >
      <div className="flex flex-col gap-1.5 px-6.5 pt-4 pb-1.5 max-lg:px-4.5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
          <CaseBreadcrumb caseId={caseId} reference={reference} onCasePage />
          {caseRecord ? (
            <nav aria-label="Case" className="flex gap-4 text-body">
              <Link className={`text-accent underline ${FOCUS_RING}`} href={`/cases/${caseId}/log`}>
                Log and replay
              </Link>
            </nav>
          ) : null}
        </div>
        <h1 className="text-case-title break-words">
          {caseRecord ? `${caseRecord.externalRef}: ${caseRecord.subject}` : 'Case'}
        </h1>
        <p className="text-body text-ink2">
          {caseRecord
            ? `${CASE_TYPE_WORDS[caseRecord.type]}, ${CASE_STATUS_WORDS[caseRecord.status].toLowerCase()}`
            : '\u00a0'}
        </p>
      </div>
      {error ? (
        <div className="px-6.5 max-lg:px-4.5">
          <RequestProblem error={error} />
        </div>
      ) : caseRecord && sessionId !== undefined && snapshot.data ? (
        <Investigation
          key={sessionId}
          sessionId={sessionId}
          snapshot={snapshot.data}
          caseRecord={caseRecord}
          firstPanes={firstPanes}
        />
      ) : (
        <LoadingPanes choice={firstPanes} onChoose={setFirstPanes} />
      )}
    </main>
  );
}
