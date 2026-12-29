import { newId } from '@caselens/contracts';
import type { SessionState } from '@caselens/renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runId, sessionId } from '../testing/fake-event-source';
import { useRunCommands, type RunCommands } from './use-run-commands';

type Answer = readonly [number, unknown];
type Run = SessionState['run'];

const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'Refused', requestId: 'r' } },
];
/** Fits a start, a retry and a cancel: each reads its own part. */
const accepted: Answer = [
  202,
  {
    run: {
      id: runId,
      sessionId,
      status: 'queued',
      phase: null,
      errorCode: null,
      startedAt: '2026-12-11T09:00:00.000Z',
      finishedAt: null,
    },
    messageId: newId('message'),
    duplicate: false,
  },
];

const runOf = (id: string): Run => ({
  id,
  status: 'interrupted',
  phase: null,
  errorCode: 'interrupted',
  errorMessage: null,
});

const sent: string[] = [];
let answers: Answer[] = [];

function setup(first: Run = runOf(runId)) {
  const client = new QueryClient();
  const onCommand = vi.fn<(runStarted: boolean) => void>();
  const { result, rerender } = renderHook(({ run }) => useRunCommands(sessionId, run, onCommand), {
    initialProps: { run: first },
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  /** Gives one command and waits until the hook has reported its end. */
  const give = async (command: (commands: RunCommands) => void) => {
    const before = onCommand.mock.calls.length;
    act(() => {
      command(result.current);
    });
    await waitFor(() => {
      expect(onCommand).toHaveBeenCalledTimes(before + 1);
    });
  };
  return { result, rerender, give, onCommand };
}

const ask = (commands: RunCommands) => {
  commands.start('Why?', () => undefined);
};
const retry = (commands: RunCommands) => {
  commands.retry();
};
const cancel = (commands: RunCommands) => {
  commands.cancel();
};
const COMMANDS = [
  ['start', ask],
  ['retry', retry],
  ['cancel', cancel],
] as const;

beforeEach(() => {
  sent.length = 0;
  answers = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((request: Request) => {
      let answer = refused(401, 'unauthenticated');
      if (request.method === 'POST') {
        sent.push(new URL(request.url).pathname);
        answer = answers.shift() ?? refused(500, 'internal_error');
      }
      const [status, body] = answer;
      return Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('whether the server accepted a run', () => {
  it.each([
    ['start', true, ask],
    ['retry', true, retry],
    ['cancel', false, cancel],
  ] as const)('is told after an accepted %s: %s', async (_name, runStarted, command) => {
    const { give, onCommand } = setup();
    answers = [accepted];

    await give(command);

    expect(onCommand.mock.calls).toEqual([[runStarted]]);
  });

  it.each(COMMANDS)('is never claimed after a refused %s', async (_name, command) => {
    const { give, onCommand } = setup();
    answers = [refused(409, 'conflict')];

    await give(command);

    expect(onCommand.mock.calls).toEqual([[false]]);
  });
});

describe('the run of a command', () => {
  it('is the one on screen when the command is given', async () => {
    const later = newId('run');
    const { give, rerender } = setup();
    answers = [accepted, accepted];
    rerender({ run: runOf(later) });

    await give(retry);
    await give(cancel);

    expect(sent).toEqual([`/api/v1/runs/${later}/retry`, `/api/v1/runs/${later}/cancel`]);
  });

  it('is needed to retry and to cancel', async () => {
    const { result, give } = setup(null);
    answers = [accepted];

    act(() => {
      result.current.retry();
      result.current.cancel();
    });
    await give(ask);

    expect(sent).toEqual([`/api/v1/sessions/${sessionId}/messages`]);
  });
});

describe('the words of a failure', () => {
  it.each(COMMANDS)('go once another command follows a failed %s', async (_name, command) => {
    const { result, give } = setup();
    answers = [refused(409, 'conflict'), refused(401, 'unauthenticated'), accepted];

    await give(command);
    await waitFor(() => {
      expect(result.current.failure).toBe('The run changed in the meantime.');
    });
    await give(cancel);
    await waitFor(() => {
      expect(result.current.failure).toBe('You are signed out.');
    });
    await give(retry);

    await waitFor(() => {
      expect(result.current.failure).toBeNull();
    });
  });
});
