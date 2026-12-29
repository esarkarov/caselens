'use client';

import type { StartRunRequest } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

import {
  ApiContractError,
  ApiError,
  isRequestNotVerified,
  tooManyRequestsWait,
  unavailableOf,
} from '@/shared/api-client';
import { RESULT_NOT_KNOWN, SERVER_ERROR_NOT_KNOWN } from '@/shared/constants/result-not-known';

import { runCapReached } from '../api/run-cap-answer';
import { cancelRun, retryRun, startRun } from '../api/runs';
import { describeRunCap } from '../utils/explain-run-cap';

type RunCommand = 'start' | 'retry' | 'cancel';

const NO_ANSWER_NOT_KNOWN =
  'No answer from the server, so the result is not known. Check the case before you try again.';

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
  if (error instanceof ApiError) {
    return error.status >= 500 ? SERVER_ERROR_NOT_KNOWN : 'That did not work. Try again.';
  }
  // An answer that breaks the contract came after the server had accepted the command.
  return error instanceof ApiContractError ? SERVER_ERROR_NOT_KNOWN : NO_ANSWER_NOT_KNOWN;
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
  const start = useMutation({
    mutationFn: (body: StartRunRequest) => startRun(sessionId, body),
  });
  const cancel = useMutation({ mutationFn: (runId: string) => cancelRun(runId) });
  const retry = useMutation({ mutationFn: (runId: string) => retryRun(runId) });
  const underway = useRef(new Set<RunCommand>());
  const submission = useRef<{ content: string; clientMsgId: string } | null>(null);

  /**
   * One request at a time for each command: two fast clicks come before `isPending` is drawn. The
   * promise ends the wait.
   */
  const sendOnce = (command: RunCommand, send: () => Promise<unknown>) => {
    if (underway.current.has(command)) return;
    underway.current.add(command);
    const release = () => {
      underway.current.delete(command);
    };
    send().then(release, release);
  };

  /** Clears the last answers. A command that still waits is left alone: `reset` loses its answer. */
  const reset = () => {
    if (!underway.current.has('start')) start.reset();
    if (!underway.current.has('cancel')) cancel.reset();
    if (!underway.current.has('retry')) retry.reset();
  };

  const failures = new Set([
    ...(cancel.error ? [describe(cancel.error, 'cancel')] : []),
    ...(retry.error ? [describe(retry.error, 'retry')] : []),
    ...(start.error ? [describe(start.error, 'start')] : []),
  ]);

  return {
    starting: start.isPending,
    cancelling: cancel.isPending,
    retrying: retry.isPending,
    /** Two commands can fail together when one was pressed while the other waited. */
    failure: failures.size === 0 ? null : [...failures].join(' '),

    start: (content: string, onStarted: () => void) => {
      sendOnce('start', () => {
        // The same question sent again after a failure keeps its id, so it starts at most one run.
        const pending =
          submission.current?.content === content
            ? submission.current
            : { content, clientMsgId: globalThis.crypto.randomUUID() };
        submission.current = pending;
        reset();
        return start.mutateAsync(pending, {
          onSuccess: () => {
            submission.current = null;
            onStarted();
          },
          onSettled: (_answer, error) => {
            onCommand(error === null);
          },
        });
      });
    },

    cancel: () => {
      if (run === null) return;
      sendOnce('cancel', () => {
        reset();
        return cancel.mutateAsync(run.id, {
          onSettled: () => {
            onCommand(false);
          },
        });
      });
    },

    retry: () => {
      if (run === null) return;
      sendOnce('retry', () => {
        reset();
        return retry.mutateAsync(run.id, {
          onSettled: (_answer, error) => {
            onCommand(error === null);
          },
        });
      });
    },
  };
}

export type RunCommands = ReturnType<typeof useRunCommands>;
