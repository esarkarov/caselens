'use client';

import type { SessionState } from '@caselens/renderer';
import { useId, useRef, useState, type SubmitEvent } from 'react';

import { ApiError } from '@/shared/api-client';

import { useCancelRun, useRetryRun, useStartRun } from '../queries';
import { isActiveRun } from '../session-stream';

const STATUS_LABELS: Readonly<Record<NonNullable<SessionState['run']>['status'], string>> = {
  queued: 'Starting',
  gathering: 'Running',
  analyzing: 'Running',
  composing: 'Running',
  validating: 'Running',
  awaiting_user: 'Ready for review',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
};

const PRIMARY =
  'rounded-md bg-teal-800 px-4 py-2 text-sm font-medium text-white hover:bg-teal-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:bg-slate-500';
const SECONDARY =
  'rounded-md border border-slate-400 px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed disabled:text-slate-500';

const describe = (error: unknown): string => {
  if (error instanceof ApiError && error.code === 'conflict') {
    return 'The run changed in the meantime.';
  }
  if (error instanceof ApiError && error.status === 401) return 'You are signed out.';
  return 'That did not work. Try again.';
};

export interface RunControlsProps {
  readonly sessionId: string;
  readonly run: SessionState['run'];
  /** Called after a command reached the server, whether or not it was accepted. */
  readonly onCommand: () => void;
}

export function RunControls({ sessionId, run, onCommand }: RunControlsProps) {
  const start = useStartRun(sessionId);
  const cancel = useCancelRun();
  const retry = useRetryRun();
  const [question, setQuestion] = useState('');
  const submission = useRef<{ content: string; clientMsgId: string } | null>(null);
  const fieldId = useId();

  const active = isActiveRun(run?.status);
  const interrupted = run?.status === 'interrupted';
  const failure = cancel.error ?? retry.error ?? start.error;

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
      <p role="status" aria-label="Run status" className="text-sm font-medium">
        {run === null ? 'No investigation yet' : STATUS_LABELS[run.status]}
      </p>
      {run?.status === 'failed' || interrupted ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {run.errorMessage ??
            (interrupted ? 'The run was interrupted. You can retry it.' : 'The run failed.')}
        </p>
      ) : null}
      {(active || interrupted) && run !== null ? (
        <div className="flex flex-wrap gap-2">
          {interrupted ? (
            <button
              type="button"
              className={PRIMARY}
              disabled={retry.isPending}
              onClick={() => {
                reset();
                retry.mutate(run.id, { onSettled: onCommand });
              }}
            >
              Retry run
            </button>
          ) : null}
          <button
            type="button"
            className={SECONDARY}
            disabled={cancel.isPending}
            onClick={() => {
              reset();
              cancel.mutate(run.id, { onSettled: onCommand });
            }}
          >
            Cancel run
          </button>
        </div>
      ) : null}
      {active ? null : (
        <form className="flex flex-col gap-2" onSubmit={submit}>
          <label htmlFor={fieldId} className="text-sm font-medium">
            Question for the agent
          </label>
          <textarea
            id={fieldId}
            className="rounded-md border border-slate-400 p-2 text-sm"
            rows={3}
            maxLength={4000}
            value={question}
            onChange={(event) => {
              setQuestion(event.target.value);
            }}
          />
          <button
            type="submit"
            className={`${PRIMARY} self-start`}
            disabled={start.isPending || question.trim() === ''}
          >
            Investigate
          </button>
        </form>
      )}
      {failure ? (
        <p role="alert" className="text-sm text-red-800">
          {describe(failure)}
        </p>
      ) : null}
    </div>
  );
}
