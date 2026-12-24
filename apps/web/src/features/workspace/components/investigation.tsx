'use client';

import type { SessionSnapshot, Surface } from '@caselens/contracts';
import { SurfaceRenderer } from '@caselens/renderer';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { useUnsentWarning } from '@/features/auth';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { useSessionActions } from '../action-queries';
import type { Connection } from '../session-stream';
import { SURFACE_CAPTIONS } from '../surface-origin';
import { useRendererHost } from '../use-renderer-host';
import { useSessionStream } from '../use-session-stream';
import { useWorkspaceCommands } from '../use-workspace-commands';
import { ActionsPanel } from './actions-panel';
import { RejectDialog } from './reject-dialog';
import { RunActivity } from './run-activity';
import { RunControls } from './run-controls';

const CONNECTION_LABELS: Readonly<Record<Connection, string>> = {
  connecting: 'Connecting',
  live: 'Live',
  reconnecting: 'Reconnecting',
  closed: 'Up to date',
  signed_out: 'Signed out',
  unavailable: 'Unavailable',
};

/** The renderer keeps the draft's text to itself; the surface says that a draft is shown. */
const holdsReplyDraft = (surface: Surface | null): boolean =>
  surface !== null &&
  Object.values(surface.elements).some((element) => element.type === 'DraftEditor');

export interface InvestigationProps {
  readonly sessionId: string;
  readonly snapshot: SessionSnapshot;
}

export function Investigation({ sessionId, snapshot }: InvestigationProps) {
  const { store, session, surfaceOrigin, status, commanded } = useSessionStream(
    sessionId,
    snapshot,
  );
  const caption = surfaceOrigin === null ? null : SURFACE_CAPTIONS[surfaceOrigin];
  const { commands, notice, generation, retryable, sending, retry, rejecting } =
    useWorkspaceCommands(sessionId, store, commanded);
  const host = useRendererHost(sessionId, commands);
  const hasSurface = useCallback(() => store.get() !== null, [store]);
  const published = useSyncExternalStore(store.subscribe, hasSurface, hasSurface);
  const hasDraft = useCallback(() => holdsReplyDraft(store.get()), [store]);
  useUnsentWarning(useSyncExternalStore(store.subscribe, hasDraft, hasDraft));

  // A request settling changes the case view too, and an idle stream does not carry it.
  const actions = useSessionActions(sessionId);
  const statuses = actions.data?.actions.map((record) => `${record.id}:${record.status}`).join();
  const seen = useRef(statuses);
  useEffect(() => {
    if (statuses === undefined) return;
    if (seen.current !== undefined && seen.current !== statuses) commanded();
    seen.current = statuses;
  }, [statuses, commanded]);

  return (
    <div
      className="grid grid-cols-1 gap-8 lg:grid-cols-[22rem_minmax(0,1fr)]"
      data-testid="investigation"
      data-connection={status.connection}
      data-last-seq={session.lastSeq}
      data-resyncs={status.resyncs}
    >
      <section aria-labelledby="investigation-heading" className="flex flex-col gap-4">
        <h2 id="investigation-heading" className="text-view-heading">
          Investigation
        </h2>
        <p role="status" aria-label="Connection" className="text-body text-ink2">
          {CONNECTION_LABELS[status.connection]}
          {status.connection === 'signed_out' ? (
            <>
              {' · '}
              <Link className={`text-accent underline ${FOCUS_RING}`} href="/sign-in">
                Sign in
              </Link>
            </>
          ) : null}
        </p>
        <RunControls
          sessionId={sessionId}
          run={session.run}
          surfaceOrigin={surfaceOrigin}
          onCommand={commanded}
        />
        <RunActivity session={session} />
        {snapshot.messages.length === 0 ? null : (
          <section aria-labelledby="messages-heading" className="text-side-pane">
            <h3 id="messages-heading" className="text-passage-heading">
              Messages
            </h3>
            <ul aria-label="Message list" className="flex flex-col gap-2">
              {snapshot.messages.map((message) => (
                <li key={message.id}>
                  <span className="font-medium">{message.role === 'user' ? 'You' : 'Agent'}: </span>
                  {message.content}
                </li>
              ))}
            </ul>
          </section>
        )}
        <ActionsPanel
          sessionId={sessionId}
          notice={notice}
          retryable={retryable}
          sending={sending}
          onRetry={retry}
          onReject={rejecting.requestReject}
        />
        <RejectDialog
          rejection={rejecting.rejection}
          onConfirm={rejecting.confirmReject}
          onCancel={rejecting.cancelReject}
        />
      </section>
      <section aria-labelledby="view-heading" className="flex min-w-0 flex-col gap-4">
        <h2 id="view-heading" className="text-view-heading">
          Case view
        </h2>
        {published ? (
          <>
            {caption === null ? null : (
              <p className="text-body text-ink2" data-testid="case-view-caption">
                {caption}
              </p>
            )}
            <SurfaceRenderer key={generation} store={store} host={host} />
          </>
        ) : (
          <p className="text-body text-ink2">No case view yet.</p>
        )}
      </section>
    </div>
  );
}
