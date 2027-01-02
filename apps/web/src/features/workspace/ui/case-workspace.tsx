'use client';

import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { caseQuery } from '@/entities/case';
import { sessionQuery } from '@/entities/session';
import { ApiError, isFinalAnswer } from '@/shared/api-client';
import { usePageReference } from '@/shared/hooks/use-page-reference';
import { RequestProblem } from '@/shared/ui/request-problem';

import { snapshotQuery } from '../api/session-reads';
import { isActiveRun } from '../utils/run-status';
import { CaseHeader } from './case-header';
import { Investigation } from './investigation';
import { NoCaseView } from './no-case-view';
import { FIRST_PANES, WorkspacePanes, type PaneChoice } from './workspace-panes';
import { ActivitySkeleton, RecordSkeleton, ViewSkeleton } from './workspace-skeleton';

/**
 * What to show instead of the case. A background refresh that fails keeps what is on screen, with
 * the text the person typed, unless the server now refuses the case to this person.
 */
function isMissing({ data, error }: { readonly data: unknown; readonly error: unknown }): boolean {
  const refused = error instanceof ApiError && (error.status === 403 || error.status === 404);
  return refused || (data === undefined && error !== null);
}

interface LoadingPanesProps {
  readonly choice: PaneChoice;
  readonly onChoose: (choice: PaneChoice) => void;
  /** It is already known that the case has no view, so the pane does not take the shape of one. */
  readonly noView: boolean;
}

/** The panes at their final size while the case is loading. */
function LoadingPanes({ choice, onChoose, noView }: LoadingPanesProps) {
  return (
    <WorkspacePanes
      choice={choice}
      onChoose={onChoose}
      caseView={noView ? <NoCaseView /> : <ViewSkeleton />}
      record={<RecordSkeleton />}
      activity={<ActivitySkeleton />}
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
  // A session without an event has neither a view nor a run. Only an answer of this visit counts: a
  // kept one may be older than the first run.
  const noView = snapshot.data
    ? snapshot.data.surface === null && !isActiveRun(snapshot.data.run?.status)
    : session.isFetchedAfterMount && session.data?.session.lastSeq === 0;
  const main = useRef<HTMLElement>(null);
  // The stream reports its own state, so a snapshot that was read once stays.
  const failed =
    [found, session].find(isMissing) ??
    (snapshot.data === undefined && snapshot.error ? snapshot : undefined);
  const caseRecord = failed ? undefined : found.data;
  const reference = caseRecord?.externalRef ?? null;
  usePageReference(reference, reference);

  return (
    <main
      ref={main}
      id="content"
      tabIndex={-1}
      className="flex min-h-[calc(100dvh-3.5rem)] flex-col outline-none lg:min-h-dvh"
    >
      {failed ? (
        <CaseHeader caseId={caseId} caseRecord={undefined}>
          <RequestProblem
            error={failed.error}
            {...(isFinalAnswer(failed.error)
              ? {}
              : {
                  retry: {
                    missing: 'The case could not be loaded.',
                    // A second fast click joins the request of the first.
                    onRetry: () => void failed.refetch({ cancelRefetch: false }),
                    focusAfter: main,
                  },
                })}
          />
        </CaseHeader>
      ) : caseRecord && sessionId !== undefined && snapshot.data ? (
        <Investigation
          key={sessionId}
          sessionId={sessionId}
          snapshot={snapshot.data}
          caseRecord={caseRecord}
          caseProblem={
            found.error
              ? {
                  error: found.error,
                  retrying: found.isFetching,
                  onRetry: () => void found.refetch({ cancelRefetch: false }),
                }
              : null
          }
          firstPanes={firstPanes}
        />
      ) : (
        <>
          <p role="status" className="sr-only">
            Loading the case…
          </p>
          <CaseHeader caseId={caseId} caseRecord={caseRecord} loading />
          <LoadingPanes choice={firstPanes} onChoose={setFirstPanes} noView={noView} />
        </>
      )}
    </main>
  );
}
