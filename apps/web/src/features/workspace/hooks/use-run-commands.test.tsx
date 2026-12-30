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
  const withMessage = (status: number, code: string, message: string): Answer => [
    status,
    { error: { code, message, requestId: 'r' } },
  ];
  const NOT_KNOWN =
    'The server is unavailable right now, so the result is not known. Check the case before you try again.';
  const SERVER_ERROR =
    'The server had an error, so the result is not known. Check the case before you try again.';

  it.each<[string, Answer | typeof NO_ANSWER, string, string?]>([
    [
      'a reached run cap',
      withMessage(
        429,
        'too_many_requests',
        'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.',
      ),
      'Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again after midnight UTC.',
    ],
    [
      'a 429',
      refused(429, 'too_many_requests'),
      'Not started: too many requests in a short time, so the server did nothing. Try again in a moment.',
    ],
    ['a 503 of a proxy', [503, ''], NOT_KNOWN],
    [
      'a 503 without model prices',
      [
        503,
        {
          error: {
            code: 'service_unavailable',
            message: 'Refused',
            requestId: 'r',
            reason: 'prices_not_set',
          },
        },
      ],
      'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.',
      NOT_KNOWN,
    ],
    [
      'a 503 of the API',
      refused(503, 'service_unavailable'),
      'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.',
      NOT_KNOWN,
    ],
    ['a 409', refused(409, 'conflict'), 'The run changed in the meantime.'],
    ['a 401', refused(401, 'unauthenticated'), 'You are signed out.'],
    [
      'a refused CSRF token',
      withMessage(
        403,
        'forbidden',
        'The request could not be verified. Reload the page and try again.',
      ),
      'Not done: this page is out of date. Reload the page, then try again.',
    ],
    ['a 500', refused(500, 'internal_error'), SERVER_ERROR],
    ['a 404', refused(404, 'not_found'), 'That did not work. Try again.'],
    ['an answer that breaks the contract', [200, { run: null }], SERVER_ERROR],
    [
      'no answer',
      NO_ANSWER,
      'No answer from the server, so the result is not known. Check the case before you try again.',
    ],
  ])(
    'after %s are the same for each command, or its own',
    async (_what, answer, words, cancelled = words) => {
      const { result, give } = setup();

      for (const [name, command] of COMMANDS) {
        answers = [answer];
        await give(command);
        await waitFor(() => {
          expect(result.current.failure).toBe(name === 'cancel' ? cancelled : words);
        });
      }
    },
  );

  it.each([
    [
      'both, the cancel first, when they differ',
      refused(401, 'unauthenticated'),
      'You are signed out. The run changed in the meantime.',
    ],
    [
      'one sentence when they are equal',
      refused(409, 'conflict'),
      'The run changed in the meantime.',
    ],
  ] as const)('of two commands that fail together are %s', async (_what, second, words) => {
    const late = Promise.withResolvers<Answer>();
    const { result, give, onCommand } = setup();
    answers = [late.promise, second];
    act(() => {
      ask(result.current);
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    await give(cancel);

    late.resolve(refused(409, 'conflict'));

    await waitFor(() => {
      expect(onCommand).toHaveBeenCalledTimes(2);
      expect(result.current.failure).toBe(words);
    });
  });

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
