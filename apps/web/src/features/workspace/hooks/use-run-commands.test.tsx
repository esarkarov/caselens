import { StartRunRequest, newId } from '@caselens/contracts';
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
const messageIds: string[] = [];
const NO_ANSWER = 'no answer';
let answers: (Answer | Promise<Answer> | typeof NO_ANSWER)[] = [];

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
  messageIds.length = 0;
  answers = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      let answer: (typeof answers)[number] = refused(401, 'unauthenticated');
      if (request.method === 'POST') {
        const { pathname } = new URL(request.url);
        sent.push(pathname);
        answer = answers.shift() ?? refused(500, 'internal_error');
        if (pathname.endsWith('/messages')) {
          messageIds.push(StartRunRequest.parse(await request.json()).clientMsgId);
        }
      }
      if (answer === NO_ANSWER) throw new TypeError('Failed to fetch');
      const [status, body] = await answer;
      return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      });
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

describe('a command that still waits when another one is pressed', () => {
  /** Leaves `waiting` without an answer, gives `pressed` and lets that one end first. */
  const overtake = async (
    waiting: (commands: RunCommands) => void,
    pressed: (commands: RunCommands) => void,
    pressedAnswer: Answer,
  ) => {
    const late = Promise.withResolvers<Answer>();
    const hook = setup();
    answers = [late.promise, pressedAnswer];
    act(() => {
      waiting(hook.result.current);
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await hook.give(pressed);
    return { ...hook, answerLate: late.resolve };
  };

  const PAIRS = [
    ['start', 'cancel', ask, cancel, true],
    ['start', 'retry', ask, retry, true],
    ['retry', 'cancel', retry, cancel, true],
    ['retry', 'start', retry, ask, true],
    ['cancel', 'start', cancel, ask, false],
    ['cancel', 'retry', cancel, retry, false],
  ] as const;

  it.each(PAIRS)('is still reported: %s, then %s', async (_w, _p, waiting, pressed, runStarted) => {
    const { onCommand, answerLate } = await overtake(waiting, pressed, accepted);

    answerLate(accepted);

    await waitFor(() => {
      expect(onCommand).toHaveBeenCalledTimes(2);
    });
    expect(onCommand).toHaveBeenLastCalledWith(runStarted);
  });

  it.each(PAIRS)('still says why it failed: %s, then %s', async (_w, _p, waiting, pressed) => {
    const { result, answerLate } = await overtake(waiting, pressed, accepted);

    answerLate(refused(409, 'conflict'));

    await waitFor(() => {
      expect(result.current.failure).toBe('The run changed in the meantime.');
    });
  });

  it.each(PAIRS)(
    'hides no failure when both fail: %s, then %s',
    async (_w, _p, waiting, pressed) => {
      const { result, answerLate } = await overtake(
        waiting,
        pressed,
        refused(401, 'unauthenticated'),
      );

      answerLate(refused(409, 'conflict'));

      await waitFor(() => {
        expect(result.current.failure).toContain('The run changed in the meantime.');
      });
      expect(result.current.failure).toContain('You are signed out.');
    },
  );

  it('is a new question the next time, once the server accepted it', async () => {
    const onStarted = vi.fn<() => void>();
    const askAndClear = (commands: RunCommands) => {
      commands.start('Why?', onStarted);
    };
    const { give, answerLate } = await overtake(askAndClear, cancel, accepted);

    answerLate(accepted);
    await waitFor(() => {
      expect(onStarted).toHaveBeenCalledTimes(1);
    });
    answers = [accepted];
    await give(askAndClear);

    expect(messageIds).toHaveLength(2);
    expect(messageIds[1]).not.toBe(messageIds[0]);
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
  it.each(COMMANDS)('say that no answer to a %s leaves the result open', async (_n, command) => {
    const { result, give } = setup();
    answers = [NO_ANSWER];

    await give(command);

    await waitFor(() => {
      expect(result.current.failure).toBe(
        'No answer from the server, so the result is not known. Check the case before you try again.',
      );
    });
  });

  it.each(COMMANDS)(
    'do not call a %s failed when only its answer is broken',
    async (_n, command) => {
      const { result, give } = setup();
      answers = [[200, { run: null }]];

      await give(command);

      await waitFor(() => {
        expect(result.current.failure).toBe(
          'The server had an error, so the result is not known. Check the case before you try again.',
        );
      });
    },
  );

  it.each(COMMANDS)('claim no open result after a refused %s', async (_name, command) => {
    const { result, give } = setup();
    answers = [refused(400, 'validation_failed')];

    await give(command);

    await waitFor(() => {
      expect(result.current.failure).toBe('That did not work. Try again.');
    });
  });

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
