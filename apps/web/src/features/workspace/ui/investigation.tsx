'use client';

import type { Case, SessionSnapshot, Surface } from '@caselens/contracts';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

import {
  DoubtedRepliesContext,
  StoredRejectionsContext,
  type StoredRejections,
} from '@/entities/session';
import { authorsBySeq, awaitsNextRun } from '@/entities/session/rules';
import { useUnsentWarning } from '@/features/auth';

import { useDoubtedReplies } from '../hooks/use-doubted-replies';
import { useRendererHost } from '../hooks/use-renderer-host';
import { useRunCommands, type RunCommands } from '../hooks/use-run-commands';
import { useRunQuestion } from '../hooks/use-run-question';
import { useSessionActions } from '../hooks/use-session-actions';
import { useSessionStream } from '../hooks/use-session-stream';
import { useWorkspaceCommands } from '../hooks/use-workspace-commands';
import { showPassage } from '../utils/passages';
import { proposalIds, warningIds } from '../utils/reading-order';
import { isActiveRun } from '../utils/run-status';
import { ActivityPane } from './activity-pane';
import { ApproveDialog } from './approve-dialog';
import { CaseHeader } from './case-header';
import { CaseView } from './case-view';
import { ReadingLine } from './reading-line';
import { RecordPane } from './record-pane';
import { RejectDialog } from './reject-dialog';
import { RunStatus, SessionStatus, type CaseProblem } from './session-status';
import { StartRunDialog } from './start-run-dialog';
import { FIRST_PANES, WorkspacePanes, type PaneChoice } from './workspace-panes';
import { ReadingLineSkeleton } from './workspace-skeleton';

/** The renderer keeps what is typed to itself; the surface says that a draft or a form is shown. */
const holdsTypedText = (surface: Surface | null): boolean =>
  surface !== null &&
  Object.values(surface.elements).some(({ type }) => type === 'DraftEditor' || type === 'Form');

export interface InvestigationProps {
  readonly sessionId: string;
  readonly snapshot: SessionSnapshot;
  readonly caseRecord: Case;
  readonly caseProblem?: CaseProblem | null;
  /** What the person had already chosen while the case was loading. */
  readonly firstPanes?: PaneChoice;
}

/** The live part of the workspace: the rest of its header, and its three panes. */
export function Investigation({
  sessionId,
  snapshot,
  caseRecord,
  caseProblem = null,
  firstPanes = FIRST_PANES,
}: InvestigationProps) {
  const { store, session, surfaceOrigin, runEvents, status, commanded } = useSessionStream(
    sessionId,
    snapshot,
  );
  const { beforeRun, accepted, question } = useRunQuestion();
  const {
    commands,
    notice,
    retryable,
    sending,
    rejectedRequest,
    retry,
    rejecting,
    unsentReason,
    reasonInDoubt,
    approving,
    offerUnderway,
    answeredOffers,
    describeFailed,
    describeAgain,
  } = useWorkspaceCommands(sessionId, store, commanded, beforeRun, accepted);
  const host = useRendererHost(sessionId, commands);
  const runCommands = useRunCommands(sessionId, session.run, commanded);
  const askedRunCommands: RunCommands = {
    ...runCommands,
    start: (content, onStarted) => {
      beforeRun(() => {
        runCommands.start(content, onStarted);
      });
    },
    retry: () => {
      beforeRun(runCommands.retry);
    },
  };
  const [choice, setChoice] = useState(firstPanes);
  const title = useRef<HTMLHeadingElement>(null);
  const surface = useSyncExternalStore(store.subscribe, store.get, store.get);
  useUnsentWarning(holdsTypedText(surface));

  const goToPassage = (elementId: string) => {
    // On a phone the passage is on the page only once its tab is open.
    flushSync(() => {
      setChoice((now) => ({ ...now, tab: 'case' }));
    });
    showPassage(elementId);
  };

  const authors = useMemo(() => authorsBySeq(runEvents, surfaceOrigin), [runEvents, surfaceOrigin]);
  const lastEvent = runEvents.at(-1);
  const author = (lastEvent && authors.get(lastEvent.seq)) ?? 'unknown';

  // A request settling changes the case view too, and an idle stream does not carry it.
  const actions = useSessionActions(sessionId);
  const statuses = actions.data?.actions.map((record) => `${record.id}:${record.status}`).join();
  const seen = useRef(statuses);
  useEffect(() => {
    if (statuses === undefined) return;
    if (seen.current !== undefined && seen.current !== statuses) commanded();
    seen.current = statuses;
  }, [statuses, commanded]);

  const latest = snapshot.run;
  // The stream can show a run that the snapshot does not hold yet.
  const latestRun = session.run?.id === latest?.id ? latest : undefined;
  const { data: read, isFetching } = actions;
  const rejections = useMemo<StoredRejections>(() => {
    const records = read?.actions ?? [];
    return {
      records,
      loading: isFetching || (read !== undefined && read.surfaceRev !== surface?.rev),
      awaitsNextRun: (rejection) => awaitsNextRun(rejection, records, latestRun),
    };
  }, [read, isFetching, surface, latestRun]);

  const doubted = useDoubtedReplies(sessionId, surface, read, answeredOffers);

  const unchecked = describeFailed || (actions.data === undefined && actions.error !== null);

  return (
    <>
      <CaseHeader
        caseId={caseRecord.id}
        caseRecord={caseRecord}
        titleRef={title}
        runStatus={<RunStatus run={session.run} surfaceOrigin={surfaceOrigin} />}
      >
        <SessionStatus
          connection={status.connection}
          notice={notice}
          inProgress={
            approving.inProgress !== null
              ? { kind: 'action', summary: approving.inProgress.summary }
              : rejecting.inProgress !== null
                ? { kind: 'rejection', summary: rejecting.inProgress.summary }
                : null
          }
          unsentReason={unsentReason}
          reasonInDoubt={reasonInDoubt}
          retryable={retryable}
          sending={sending}
          onRetry={retry}
          checkProblem={unchecked ? { error: actions.error, onRetry: describeAgain } : null}
          caseProblem={caseProblem}
          titleRef={title}
        />
        {actions.isPending && proposalIds(surface).length > 0 ? (
          <ReadingLineSkeleton />
        ) : (
          <ReadingLine
            surface={surface}
            actions={actions.data}
            answered={answeredOffers}
            underway={offerUnderway}
            doubted={doubted}
            onShow={goToPassage}
          />
        )}
      </CaseHeader>
      <div
        className="flex flex-1 flex-col"
        data-testid="investigation"
        data-connection={status.connection}
        data-last-seq={session.lastSeq}
        data-resyncs={status.resyncs}
      >
        <WorkspacePanes
          choice={choice}
          onChoose={setChoice}
          caseView={
            <StoredRejectionsContext value={rejections}>
              <DoubtedRepliesContext value={doubted}>
                <CaseView
                  run={session.run}
                  author={author}
                  published={surface !== null}
                  origin={surfaceOrigin}
                  store={store}
                  host={host}
                  commands={askedRunCommands}
                />
              </DoubtedRepliesContext>
            </StoredRejectionsContext>
          }
          record={
            <RecordPane
              sessionId={sessionId}
              caseRecord={caseRecord}
              surface={surface}
              answered={answeredOffers}
              rejectedRequest={rejectedRequest}
              onReject={rejecting.requestReject}
              runEvents={runEvents}
              run={
                session.run === null ? 'none' : isActiveRun(session.run.status) ? 'active' : 'ended'
              }
              author={author}
            />
          }
          activity={
            <ActivityPane
              session={session}
              runEvents={runEvents}
              authors={authors}
              messages={snapshot.messages}
              commands={askedRunCommands}
            />
          }
        />
      </div>
      <StartRunDialog {...question} />
      <RejectDialog
        rejection={rejecting.rejection}
        ended={rejecting.ended}
        problem={rejecting.problem}
        problemUnknown={rejecting.problemUnknown}
        sending={rejecting.sending}
        onConfirm={rejecting.confirmReject}
        onCancel={rejecting.cancelReject}
      />
      <ApproveDialog
        approval={approving.approval}
        warnings={warningIds(surface)}
        sending={approving.sending}
        onConfirm={approving.confirmApprove}
        onCancel={approving.cancelApprove}
        onShow={(elementId) => {
          // The dialog holds the focus until it is gone.
          flushSync(approving.cancelApprove);
          goToPassage(elementId);
        }}
      />
    </>
  );
}
