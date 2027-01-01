'use client';

import type { SurfaceOrigin } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import { LogIn } from 'lucide-react';
import Link from 'next/link';
import type { RefObject } from 'react';

import { Button } from '@/shared/ui/button';
import { FIELD } from '@/shared/ui/field';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Message, type MessageProps } from '@/shared/ui/message';
import { Notice } from '@/shared/ui/notice';
import { RequestProblem } from '@/shared/ui/request-problem';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import type { CommandNotice } from '../models/command-notice';
import type { Connection } from '../models/connection';
import type { InProgress } from '../models/in-progress';
import { awaitingUserWord } from '../utils/awaiting-user-word';
import { describeInProgress, describeOutcome, toneOf } from '../utils/explain-command';

type RunState = NonNullable<SessionState['run']>['status'];

const STATUS_LABELS: Readonly<Record<Exclude<RunState, 'awaiting_user'>, string>> = {
  queued: 'Starting',
  gathering: 'Running',
  analyzing: 'Running',
  composing: 'Running',
  validating: 'Running',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
};

const runWord = (run: SessionState['run'], origin: SurfaceOrigin | null): string => {
  if (run === null) return 'No investigation yet';
  return run.status === 'awaiting_user' ? awaitingUserWord(origin) : STATUS_LABELS[run.status];
};

/** Only trouble is mentioned. */
const connectionTrouble = (
  connection: Connection,
): Pick<MessageProps, 'tone' | 'title' | 'detail' | 'icon'> | null => {
  switch (connection) {
    case 'reconnecting':
      return {
        tone: 'warning',
        title: 'Updates paused.',
        detail: 'What you see may be out of date.',
      };
    case 'unavailable':
      return {
        tone: 'warning',
        title: 'Updates stopped.',
        detail: 'What you see may be out of date. Reload the page.',
      };
    case 'signed_out':
      return {
        tone: 'progress',
        icon: LogIn,
        title: 'You are signed out.',
        detail: (
          <Link className={`text-accent underline ${FOCUS_RING}`} href="/sign-in">
            Sign in
          </Link>
        ),
      };
    case 'connecting':
    case 'live':
    case 'closed':
      return null;
  }
};

export interface CaseProblem {
  readonly error: unknown;
  readonly retrying: boolean;
  readonly onRetry: () => void;
}

export interface SessionStatusProps {
  readonly connection: Connection;
  readonly notice: CommandNotice | null;
  /** A confirmed action or rejection that is still on its way after its dialog was closed. */
  readonly inProgress: InProgress | null;
  /** What the person typed for a reject that did not go through. */
  readonly unsentReason: string | null;
  /** The same for a reject of which nobody knows whether it went through. */
  readonly reasonInDoubt: string | null;
  readonly retryable: boolean;
  readonly sending: boolean;
  readonly onRetry: () => void;
  /** The read of the action offers failed, so no card can say what it would do. */
  readonly checkProblem: { readonly error: unknown; readonly onRetry: () => void } | null;
  /** The case is on the page, and a later read of it failed. */
  readonly caseProblem: CaseProblem | null;
  /** Takes the focus from a message that goes. */
  readonly titleRef: RefObject<HTMLHeadingElement | null>;
}

export function RunStatus({
  run,
  surfaceOrigin,
}: Readonly<{ run: SessionState['run']; surfaceOrigin: SurfaceOrigin | null }>) {
  return (
    <p role="status" aria-label="Run status" className="font-semibold">
      {runWord(run, surfaceOrigin)}
    </p>
  );
}

const TypedReason = ({ words, reason }: Readonly<{ words: string; reason: string }>) => (
  <label className="flex max-w-xl flex-col gap-1 text-label font-semibold">
    {words}
    <textarea readOnly rows={2} value={reason} className={`font-normal ${FIELD}`} />
  </label>
);

/** The part of the header that the session changes; seen in every layout, whatever pane is open. */
export function SessionStatus({
  connection,
  notice,
  inProgress,
  unsentReason,
  reasonInDoubt,
  retryable,
  sending,
  onRetry,
  checkProblem,
  caseProblem,
  titleRef,
}: SessionStatusProps) {
  return (
    <>
      <Message
        {...(connectionTrouble(connection) ?? { tone: null })}
        live={{ role: 'status', 'aria-label': 'Connection' }}
      />
      {caseProblem === null ? null : (
        <RequestProblem
          error={caseProblem.error}
          retry={{
            missing: 'The case could not be refreshed, so its details may be out of date.',
            onRetry: caseProblem.onRetry,
            kept: true,
            retrying: caseProblem.retrying,
            focusAfter: titleRef,
          }}
        />
      )}
      <Notice
        label="Action in progress"
        notice={
          inProgress && {
            id: 1,
            tone: 'sending',
            text: describeInProgress(inProgress),
            roomFor: titleAndDetail(
              describeOutcome(
                { kind: inProgress.kind === 'action' ? 'executed' : 'proposal_rejected' },
                inProgress.summary,
              ),
            ).detail,
          }
        }
      />
      <Notice
        label="Action result"
        notice={
          notice && {
            id: notice.id,
            tone: toneOf(notice.outcome),
            text: describeOutcome(notice.outcome, notice.summary),
          }
        }
      />
      {unsentReason === null ? null : (
        <TypedReason
          words="The reason you typed was not saved. You can copy it."
          reason={unsentReason}
        />
      )}
      {reasonInDoubt === null ? null : (
        <TypedReason
          words="It is not known whether your reason was saved. You can copy it."
          reason={reasonInDoubt}
        />
      )}
      {retryable ? (
        <Button
          variant="outline"
          size="small"
          className="self-start"
          pending={sending}
          pendingWords="Sending…"
          onClick={onRetry}
        >
          Retry the request
        </Button>
      ) : null}
      {checkProblem === null ? null : (
        <RequestProblem
          error={checkProblem.error}
          retry={{
            missing:
              'The server check could not be loaded, so nothing can be sent from the case view.',
            onRetry: checkProblem.onRetry,
            focusAfter: titleRef,
          }}
        />
      )}
    </>
  );
}
