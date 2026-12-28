'use client';

import type { SessionState } from '@caselens/renderer';
import { useRef } from 'react';

import {
  ApiError,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';
import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/lib/result-not-known';

import { useCancelRun, useRetryRun, useStartRun } from './infrastructure/queries';
import { describeRunCap } from './domain/run-cap';
import { runCapReached } from './infrastructure/run-cap-answer';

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

/**
 * Starts, retries and cancels the session's run, for the panes that offer it.
 * `onCommand` is called after a command was answered or got no answer, and is told whether the
 * server accepted a run.
 */
export function useRunCommands(
  sessionId: string,
  run: SessionState['run'],
  onCommand: (runStarted: boolean) => void,
) {
  const start = useStartRun(sessionId);
  const cancel = useCancelRun();
  const retry = useRetryRun();
  const submission = useRef<{ content: string; clientMsgId: string } | null>(null);

  const reset = () => {
    start.reset();
    cancel.reset();
    retry.reset();
  };

  return {
    starting: start.isPending,
    cancelling: cancel.isPending,
    retrying: retry.isPending,
    failure: cancel.error
      ? describe(cancel.error, 'cancel')
      : retry.error
        ? describe(retry.error, 'retry')
        : start.error
          ? describe(start.error, 'start')
          : null,

    start: (content: string, onStarted: () => void) => {
      if (start.isPending) return;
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
          onStarted();
        },
        onSettled: (_answer, error) => {
          onCommand(error === null);
        },
      });
    },

    cancel: () => {
      if (run === null) return;
      reset();
      cancel.mutate(run.id, {
        onSettled: () => {
          onCommand(false);
        },
      });
    },

    retry: () => {
      if (run === null) return;
      reset();
      retry.mutate(run.id, {
        onSettled: (_answer, error) => {
          onCommand(error === null);
        },
      });
    },
  };
}

export type RunCommands = ReturnType<typeof useRunCommands>;
