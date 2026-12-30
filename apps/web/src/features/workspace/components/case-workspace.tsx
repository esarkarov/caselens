'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { caseQuery } from '@/entities/case';
import { sessionQuery } from '@/entities/session';
import { ApiError } from '@/shared/api-client';
import { usePageReference } from '@/shared/hooks/use-page-reference';
import { RequestProblem } from '@/shared/ui/request-problem';

import { snapshotQuery } from '../api/session-reads';
import { CaseHeader } from './case-header';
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
    <WorkspacePanes
      choice={choice}
      onChoose={onChoose}
      caseView={<CaseViewLoading />}
      record={loading}
      activity={loading}
    />
  );
}

export function CaseWorkspace({ caseId }: Readonly<{ caseId: string }>) {
  const [firstPanes, setFirstPanes] = useState(FIRST_PANES);
  const found = useQuery(caseQuery(caseId));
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
      {error ? (
        <CaseHeader caseId={caseId} caseRecord={undefined}>
          <RequestProblem error={error} />
        </CaseHeader>
      ) : caseRecord && sessionId !== undefined && snapshot.data ? (
        <Investigation
          key={sessionId}
          sessionId={sessionId}
          snapshot={snapshot.data}
          caseRecord={caseRecord}
          firstPanes={firstPanes}
        />
      ) : (
        <>
          <CaseHeader caseId={caseId} caseRecord={caseRecord} />
          <LoadingPanes choice={firstPanes} onChoose={setFirstPanes} />
        </>
      )}
    </main>
  );
}
