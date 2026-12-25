'use client';

import type { Case, SessionSnapshot, Surface } from '@caselens/contracts';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { useUnsentWarning } from '@/features/auth';

import { useSessionActions } from '../action-queries';
import { authorsBySeq } from '../message-author';
import { isActiveRun } from '../session-stream';
import { useRendererHost } from '../use-renderer-host';
import { useRunCommands } from '../use-run-commands';
import { useSessionStream } from '../use-session-stream';
import { useWorkspaceCommands } from '../use-workspace-commands';
import { ActivityPane } from './activity-pane';
import { CaseView } from './case-view';
import { RecordPane } from './record-pane';
import { RejectDialog } from './reject-dialog';
import { SessionStatus } from './session-status';
import { FIRST_PANES, WorkspacePanes, type PaneChoice } from './workspace-panes';

/** The renderer keeps the draft's text to itself; the surface says that a draft is shown. */
const holdsReplyDraft = (surface: Surface | null): boolean =>
  surface !== null &&
  Object.values(surface.elements).some((element) => element.type === 'DraftEditor');

export interface InvestigationProps {
  readonly sessionId: string;
  readonly snapshot: SessionSnapshot;
  readonly caseRecord: Case;
  /** What the person had already chosen while the case was loading. */
  readonly firstPanes?: PaneChoice;
}

/** The live part of the workspace: the rest of its header, and its three panes. */
export function Investigation({
  sessionId,
  snapshot,
  caseRecord,
  firstPanes = FIRST_PANES,
}: InvestigationProps) {
  const { store, session, surfaceOrigin, runEvents, status, commanded } = useSessionStream(
    sessionId,
    snapshot,
  );
  const {
    commands,
    notice,
    generation,
    retryable,
    sending,
    retry,
    rejecting,
    describeFailed,
    describeAgain,
  } = useWorkspaceCommands(sessionId, store, commanded);
  const host = useRendererHost(sessionId, commands);
  const runCommands = useRunCommands(sessionId, session.run, commanded);
  const [choice, setChoice] = useState(firstPanes);
  const hasSurface = useCallback(() => store.get() !== null, [store]);
  const published = useSyncExternalStore(store.subscribe, hasSurface, hasSurface);
  const hasDraft = useCallback(() => holdsReplyDraft(store.get()), [store]);
  useUnsentWarning(useSyncExternalStore(store.subscribe, hasDraft, hasDraft));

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

  const unchecked = describeFailed || (actions.data === undefined && actions.error !== null);

  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line px-6.5 pb-4 max-lg:px-4.5">
        <SessionStatus
          run={session.run}
          surfaceOrigin={surfaceOrigin}
          connection={status.connection}
          notice={notice}
          retryable={retryable}
          sending={sending}
          onRetry={retry}
          checkProblem={unchecked ? { error: actions.error, onRetry: describeAgain } : null}
        />
      </div>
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
            <CaseView
              run={session.run}
              author={author}
              published={published}
              origin={surfaceOrigin}
              generation={generation}
              store={store}
              host={host}
              commands={runCommands}
            />
          }
          record={
            <RecordPane
              sessionId={sessionId}
              caseRecord={caseRecord}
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
              commands={runCommands}
            />
          }
        />
      </div>
      <RejectDialog
        rejection={rejecting.rejection}
        onConfirm={rejecting.confirmReject}
        onCancel={rejecting.cancelReject}
      />
    </>
  );
}
