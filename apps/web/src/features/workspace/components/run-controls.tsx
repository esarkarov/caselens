'use client';

import type { SurfaceOrigin } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import { useId, useRef, useState, type SubmitEvent } from 'react';

import { useUnsentWarning } from '@/features/auth';
import {
  ApiError,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';
import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/lib/result-not-known';
import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';

import { useCancelRun, useRetryRun, useStartRun } from '../queries';
import { describeRunCap, runCapReached } from '../run-cap';
import { isActiveRun } from '../session-stream';
import { awaitingUserWord } from '../surface-origin';

type RunStatus = NonNullable<SessionState['run']>['status'];

const STATUS_LABELS: Readonly<Record<Exclude<RunStatus, 'awaiting_user'>, string>> = {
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

type RunCommand = 'start' | 'retry' | 'cancel';

const describe = (error: unknown, command: RunCommand): string => {
  const cap = runCapReached(error);
  if (cap !== null) return describeRunCap(cap);
  const wait = tooManyRequestsWait(error);
  if (wait !== null) {
    return `Not started: too many requests in a short time, so the server did nothing. Try again ${wait}.`;
  }
  const unavailable = unavailableOf(error);
  if (unavailable !== null) {
    // A run start answers its own 503 before it stores anything; a cancel never raises one.
    if (unavailable !== 'reported' || command === 'cancel') return RESULT_NOT_KNOWN;
    return error instanceof ApiError && error.reason === 'prices_not_set'
      ? 'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.'
      : 'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.';
  }
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'The run changed in the meantime.';
  }
  if (error instanceof ApiError && error.status === 401) return 'You are signed out.';
  if (isRequestNotVerified(error)) {
    return 'Not done: this page is out of date. Reload the page, then try again.';
  }
  if (error instanceof ApiError && error.status >= 500) return SERVER_ERROR_NOT_KNOWN;
  return 'That did not work. Try again.';
};

const statusWord = (status: RunStatus, origin: SurfaceOrigin | null): string =>
  status === 'awaiting_user' ? awaitingUserWord(origin) : STATUS_LABELS[status];

export interface RunControlsProps {
  readonly sessionId: string;
  readonly run: SessionState['run'];
  /** Who made the view on screen, which names a run that waits for the person. */
  readonly surfaceOrigin: SurfaceOrigin | null;
  /** Called after a command reached the server, whether or not it was accepted. */
  readonly onCommand: () => void;
}

export function RunControls({ sessionId, run, surfaceOrigin, onCommand }: RunControlsProps) {
  const start = useStartRun(sessionId);
  const cancel = useCancelRun();
  const retry = useRetryRun();
  const [question, setQuestion] = useState('');
  const submission = useRef<{ content: string; clientMsgId: string } | null>(null);
  const fieldId = useId();
  useUnsentWarning(question.trim() !== '');

  const active = isActiveRun(run?.status);
  const interrupted = run?.status === 'interrupted';
  const failure: { error: Error; command: RunCommand } | null = cancel.error
    ? { error: cancel.error, command: 'cancel' }
    : retry.error
      ? { error: retry.error, command: 'retry' }
      : start.error
        ? { error: start.error, command: 'start' }
        : null;

  const reset = () => {
    start.reset();
    cancel.reset();
    retry.reset();
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    const content = question.trim();
    if (content === '' || start.isPending) return;
    // The same question sent again after a failure keeps its id, so it starts at most one run.
    const pending =
      submission.current?.content === content
        ? submission.current
        : { content, clientMsgId: globalThis.crypto.randomUUID() };
    submission.current = pending;
    reset();
    start.mutate(pending, {
      onSuccess: () => {
        submission.current = null;
        setQuestion('');
      },
      onSettled: onCommand,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <p role="status" aria-label="Run status" className="text-body font-semibold">
        {run === null ? 'No investigation yet' : statusWord(run.status, surfaceOrigin)}
      </p>
      {run?.status === 'failed' || interrupted ? (
        <p className="rounded-control border-[1.5px] border-bad bg-sheet p-3 text-body text-ink">
          {run.errorMessage ??
            (interrupted ? 'The run was interrupted. You can retry it.' : 'The run failed.')}
        </p>
      ) : null}
      {(active || interrupted) && run !== null ? (
        <div className="flex flex-wrap gap-2">
          {interrupted ? (
            <Button
              disabled={retry.isPending}
              onClick={() => {
                reset();
                retry.mutate(run.id, { onSettled: onCommand });
              }}
            >
              Retry run
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={cancel.isPending}
            onClick={() => {
              reset();
              cancel.mutate(run.id, { onSettled: onCommand });
            }}
          >
            Cancel run
          </Button>
        </div>
      ) : null}
      {active ? null : (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <label htmlFor={fieldId} className={FIELD_LABEL}>
            Question for the agent
          </label>
          <textarea
            id={fieldId}
            className={FIELD}
            rows={3}
            maxLength={4000}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
            }}
          />
          <Button
            type="submit"
            className="self-start"
            disabled={start.isPending || question.trim() === ''}
          >
            Investigate
          </Button>
        </form>
      )}
      {failure ? (
        <p role="alert" className="text-body text-bad">
          {describe(failure.error, failure.command)}
        </p>
      ) : null}
    </div>
  );
}
