'use client';

import type { StartRunRequest } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import { useMutation } from '@tanstack/react-query';
import { useRef } from 'react';

import type { Tone } from '@/shared/models/tone';

import { runCommandProblem } from '../api/run-command-error';
import { cancelRun, retryRun, startRun } from '../api/runs';
import type { RunCommand, RunCommandProblem } from '../models/run-command-problem';
import { describeRunCommandProblem, toneOfRunCommandProblem } from '../utils/explain-run-command';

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

  const problemOf = (error: Error | null, command: RunCommand): RunCommandProblem[] =>
    error === null ? [] : [runCommandProblem(error, command)];
  const problems = [
    ...problemOf(cancel.error, 'cancel'),
    ...problemOf(retry.error, 'retry'),
    ...problemOf(start.error, 'start'),
  ];
  const failures = new Set(problems.map(describeRunCommandProblem));
  const tones = problems.map(toneOfRunCommandProblem);
  // Of several, the one that leaves most open: what nobody knows, then what went wrong.
  const failureTone: Tone =
    (['warning', 'problem'] as const).find((tone) => tones.includes(tone)) ?? 'progress';

  return {
    starting: start.isPending,
    cancelling: cancel.isPending,
    retrying: retry.isPending,
    /** Two commands can fail together when one was pressed while the other waited. */
    failure: failures.size === 0 ? null : [...failures].join(' '),
    failureTone,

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
