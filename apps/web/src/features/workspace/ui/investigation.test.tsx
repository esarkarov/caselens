import { StartRunRequest, type SessionSnapshot, type Surface } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AccountMenu, SessionBoundary, SignOutProvider } from '@/features/auth';
import { ThemeProvider } from '@/shared/ui/theme-provider';

import {
  FakeEventSource,
  caseRecord,
  events,
  runId,
  sessionId,
  snapshot,
} from '../testing/fake-event-source';
import { Investigation } from './investigation';

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly body: unknown;
}

const sent: Sent[] = [];
const server: {
  current: SessionSnapshot;
  command: (request: Sent) => [number, unknown] | Promise<[number, unknown]>;
} = {
  current: snapshot(0),
  command: () => [500, {}],
};

const run = {
  id: runId,
  sessionId,
  status: 'queued',
  phase: null,
  errorCode: null,
  startedAt: '2026-12-02T10:00:00.000Z',
  finishedAt: null,
};
const accepted = (): [number, unknown] => [
  202,
  { run, messageId: `msg_${'b'.repeat(32)}`, duplicate: false },
];
const refused = (status: number, code: string, reason?: unknown): [number, unknown] => [
  status,
  { error: { code, message: 'no', requestId: 'r', ...(reason === undefined ? {} : { reason }) } },
];
const SERVER_ERROR =
  'The server had an error, so the result is not known. Check the case before you try again.';
const ORG = globalThis.crypto.randomUUID();
const ME = {
  principal: { userId: globalThis.crypto.randomUUID(), organizationId: ORG, role: 'tier1' },
  organization: { id: ORG, name: 'Harbor Goods', slug: 'harbor' },
};

const reads: Readonly<Partial<Record<string, unknown>>> = {
  me: ME,
  actions: { surfaceRev: null, offers: [], actions: [] },
  policies: { items: [] },
};

function show(first: SessionSnapshot) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  server.current = first;
  render(
    <QueryClientProvider client={client}>
      <Investigation sessionId={sessionId} snapshot={first} caseRecord={caseRecord} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const activity = () => within(screen.getByRole('region', { name: 'Activity' }));
const button = (name: string) => activity().queryByRole('button', { name });
const usable = (name: string) => {
  const found = button(name);
  return found !== null && found.getAttribute('aria-disabled') !== 'true';
};
const runStatus = () => screen.getByRole('status', { name: 'Run status' });
const commands = () => sent.filter((request) => request.method === 'POST');

describe('Investigation', () => {
  beforeEach(() => {
    sent.length = 0;
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const text = await request.text();
        const entry: Sent = {
          method: request.method,
          path: new URL(request.url).pathname,
          body: text === '' ? null : (JSON.parse(text) as unknown),
        };
        sent.push(entry);
        const [status, body] =
          entry.method === 'POST'
            ? await server.command(entry)
            : [200, reads[entry.path.split('/').at(-1) ?? ''] ?? server.current];
        return new Response(JSON.stringify(body), {
          status,
          headers: {
            'content-type': 'application/json',
            ...(status === 429 ? { 'retry-after': '20' } : {}),
          },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    [null, 'No investigation yet', ['Investigate']],
    ['awaiting_user', 'Finished', ['Investigate']],
    ['cancelled', 'Cancelled', ['Investigate']],
    ['completed', 'Completed', ['Investigate']],
    ['failed', 'Failed', ['Investigate']],
    ['gathering', 'Running', ['Cancel run']],
    ['validating', 'Running', ['Cancel run']],
    ['interrupted', 'Interrupted', ['Retry run', 'Cancel run', 'Investigate']],
  ] as const)('offers the controls that fit a %s run', async (status, label, offered) => {
    const user = show(snapshot(1, status));
    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');

    expect(runStatus()).toHaveTextContent(label);
    for (const name of ['Investigate', 'Cancel run', 'Retry run']) {
      expect(usable(name), name).toBe((offered as readonly string[]).includes(name));
    }
  });

  describe('who made the case view', () => {
    const VIEW = {
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'case-view',
      rev: 0,
      root: 'title',
      elements: { title: { id: 'title', type: 'Heading', v: 1, props: { text: 'Case HG-1' } } },
      state: {},
    } as const;
    const caption = () => screen.queryByTestId('case-view-caption');

    it.each([
      [
        'agent',
        'Composed by the AI agent. The server checked its form, not its claims.',
        'Ready for you to review',
      ],
      [
        'template_model_off',
        'Made by CaseLens from the case record.',
        'Finished without the AI model',
      ],
      ['template_view_failed', 'Made by CaseLens from the case record.', 'Finished'],
      ['unknown', null, 'Finished'],
      [undefined, null, 'Finished'],
    ] as const)('%s: caption %j, run word %j', (origin, text, word) => {
      show(
        snapshot(1, 'awaiting_user', {
          surface: VIEW,
          ...(origin === undefined ? {} : { surfaceOrigin: origin }),
        }),
      );

      expect(runStatus()).toHaveTextContent(word);
      expect(runStatus()).not.toHaveTextContent('Ready for review');
      if (text === null) expect(caption()).toBeNull();
      else expect(caption()).toHaveTextContent(text);
    });

    it('names a failed run as before, whatever made the view', () => {
      show(snapshot(1, 'failed', { surface: VIEW, surfaceOrigin: 'template_view_failed' }));

      expect(runStatus()).toHaveTextContent('Failed');
      expect(caption()).toHaveTextContent('Made by CaseLens from the case record.');
    });

    it.each([
      ['the view first', ['view', 'status']],
      ['the run status first', ['status', 'view']],
    ] as const)(
      'never shows "Ready for you to review" over a template: %s',
      async (_order, order) => {
        show(snapshot(2, 'composing', { surface: VIEW, surfaceOrigin: 'agent' }));
        const template = {
          type: 'surface.snapshot',
          payload: {
            rev: 1,
            surface: {
              ...VIEW,
              rev: 1,
              elements: { title: { ...VIEW.elements.title, props: { text: 'Template' } } },
            },
            origin: 'template_model_off',
          },
        } as const;
        const seen: string[] = [];
        const look = () => {
          if (screen.queryByText('Template')) seen.push(runStatus().textContent);
        };

        // A settled run makes the page read the snapshot, which may still have more to follow.
        server.current = snapshot(4, 'awaiting_user', {
          surface: template.payload.surface,
          surfaceOrigin: 'template_model_off',
        });

        let seq = 2;
        for (const step of order) {
          seq += 1;
          const live = await waitFor(() => {
            const open = FakeEventSource.instances.findLast((source) => source.readyState !== 2);
            if (!open) throw new Error('no open stream');
            return open;
          });
          act(() => {
            if (live.readyState === 0) live.open();
            live.send(seq, step === 'view' ? template : events.finished);
          });
          look();
        }

        expect(seen).not.toContain('Ready for you to review');
        expect(runStatus()).toHaveTextContent('Finished without the AI model');
        expect(caption()).toHaveTextContent('Made by CaseLens from the case record.');
      },
    );
  });

  it('starts a run with the question and follows it', async () => {
    const user = show(snapshot(0));
    server.command = () => {
      server.current = snapshot(2, 'gathering');
      return accepted();
    };

    await user.type(screen.getByLabelText('Question for the agent'), '  Why is it late?  ');
    await user.click(screen.getByRole('button', { name: 'Investigate' }));

    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(1);
    });
    const [command] = commands();
    expect(command?.path).toBe(`/api/v1/sessions/${sessionId}/messages`);
    expect(StartRunRequest.parse(command?.body).content).toBe('Why is it late?');
    expect(FakeEventSource.instances[0]?.url).toContain('after=0');
    act(() => {
      FakeEventSource.instances[0]?.send(1, events.started);
    });
    expect(runStatus()).toHaveTextContent('Starting');
  });

  it('keeps the client message id when the same question is sent again after a failure', async () => {
    const user = show(snapshot(0));
    server.command = () => refused(500, 'internal_error');
    const field = screen.getByLabelText('Question for the agent');
    const send = () => user.click(screen.getByRole('button', { name: 'Investigate' }));
    const ids = () => commands().map((request) => StartRunRequest.parse(request.body).clientMsgId);

    await user.type(field, 'Why?');
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_ERROR);
    await send();
    await waitFor(() => {
      expect(commands()).toHaveLength(2);
    });
    await user.type(field, ' Really?');
    await send();
    await waitFor(() => {
      expect(commands()).toHaveLength(3);
    });

    const [first, again, changed] = ids();
    expect(again).toBe(first);
    expect(changed).not.toBe(first);
  });

  it('uses a new client message id for the next question after a success', async () => {
    const user = show(snapshot(0));
    server.command = accepted;
    const send = async () => {
      await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
      await user.click(screen.getByRole('button', { name: 'Investigate' }));
      await waitFor(() => {
        expect(screen.getByLabelText('Question for the agent')).toHaveValue('');
      });
    };

    await send();
    await send();

    const [first, second] = commands().map((request) => StartRunRequest.parse(request.body));
    expect(second?.clientMsgId).not.toBe(first?.clientMsgId);
  });

  it('names a 429 and its wait, and keeps the question for later', async () => {
    const user = show(snapshot(0));
    server.command = () => refused(429, 'too_many_requests');

    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Investigate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not started: too many requests in a short time, so the server did nothing. Try again in 20 seconds.',
    );
    expect(screen.getByLabelText('Question for the agent')).toHaveValue('Why?');
    expect(runStatus()).toHaveTextContent('No investigation yet');
  });

  it.each([
    ['a question', snapshot(0), 'Investigate'],
    ['a retry', snapshot(1, 'interrupted'), 'Retry run'],
  ] as const)(
    'names the reached daily cap of %s and when it opens, and shows no run as started',
    async (_what, first, control) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-24T23:59:40.000Z'));
      try {
        const user = show(first);
        server.command = () => [
          429,
          {
            error: {
              code: 'too_many_requests',
              message:
                'Your organization has reached its daily limit of agent runs. Runs can start again after midnight UTC.',
              requestId: 'r',
            },
          },
        ];

        if (control === 'Investigate') {
          await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
        }
        await user.click(activity().getByRole('button', { name: control }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'Not started: your organization has reached its daily limit of agent runs, so no run was started. Runs can start again on 25 December 2026 at 00:00 UTC.',
        );
        expect(runStatus()).toHaveTextContent(
          control === 'Investigate' ? 'No investigation yet' : 'Interrupted',
        );
        expect(FakeEventSource.instances).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each([
    ['a question', snapshot(0), 'Investigate'],
    ['a retry', snapshot(1, 'interrupted'), 'Retry run'],
  ] as const)(
    'says that other runs hold back %s, and names no date',
    async (_what, first, control) => {
      const user = show(first);
      server.command = () => refused(429, 'too_many_requests', 'other_runs_active');
      if (control === 'Investigate') {
        await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
      }
      await user.click(activity().getByRole('button', { name: control }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        "Not started: other agent runs are still working, and together they could reach this month's spending limit. Try again when one of them has finished.",
      );
      expect(alert).not.toHaveTextContent(/UTC|seconds/);
      expect(usable(control)).toBe(true);
      expect(FakeEventSource.instances).toHaveLength(0);
    },
  );

  it('asks for a reload after a refused CSRF token and sends nothing again', async () => {
    const user = show(snapshot(0));
    server.command = () => [
      403,
      {
        error: {
          code: 'forbidden',
          message: 'The request could not be verified. Reload the page and try again.',
          requestId: 'r',
        },
      },
    ];

    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Investigate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Not done: this page is out of date. Reload the page, then try again.',
    );
    expect(commands()).toHaveLength(1);
  });

  describe('when the server is unavailable', () => {
    const NOT_STARTED =
      'Not started: the server is unavailable right now. Nothing was started. If this continues, ask an administrator.';
    const NOT_KNOWN =
      'The server is unavailable right now, so the result is not known. Check the case before you try again.';
    const bare = (status: number) => (): [number, unknown] => [status, ''];

    it.each([
      ['a question', snapshot(0), 'Investigate'],
      ['a retry', snapshot(1, 'interrupted'), 'Retry run'],
    ] as const)(
      'says nothing was started for %s, when the server said so in its error body',
      async (_what, first, control) => {
        const user = show(first);
        server.command = () => refused(503, 'service_unavailable');

        if (control === 'Investigate') {
          await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
        }
        await user.click(activity().getByRole('button', { name: control }));

        expect(await screen.findByRole('alert')).toHaveTextContent(NOT_STARTED);
        expect(FakeEventSource.instances).toHaveLength(0);
      },
    );

    it.each([
      ['a 502 without the error body', bare(502)],
      ['a 503 without the error body', bare(503)],
      ['a 504 without the error body', bare(504)],
      [
        'the 503 of a server that is closing',
        (): [number, unknown] => [
          503,
          { error: 'Service Unavailable', message: 'Service Unavailable', statusCode: 503 },
        ],
      ],
    ])('says the result of a question is not known after %s', async (_what, answer) => {
      const user = show(snapshot(0));
      server.command = answer;

      await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
      await user.click(screen.getByRole('button', { name: 'Investigate' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(NOT_KNOWN);
      expect(alert).not.toHaveTextContent(/Nothing was started|price/i);
      expect(screen.getByLabelText('Question for the agent')).toHaveValue('Why?');
    });

    it('says the result of a cancel is not known, even with the error body', async () => {
      const user = show(snapshot(4, 'gathering'));
      server.command = () => refused(503, 'service_unavailable');

      await user.click(screen.getByRole('button', { name: 'Cancel run' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(NOT_KNOWN);
    });

    const PRICES =
      'Not started: runs are paused until an operator sets the model prices. Nothing was sent to the model.';

    it.each([
      ['a question', snapshot(0), 'Investigate'],
      ['a retry', snapshot(1, 'interrupted'), 'Retry run'],
    ] as const)(
      'says runs are paused for prices for %s, only when the server gave that reason',
      async (_what, first, control) => {
        const user = show(first);
        server.command = () => refused(503, 'service_unavailable', 'prices_not_set');

        if (control === 'Investigate') {
          await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
        }
        await user.click(activity().getByRole('button', { name: control }));

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(PRICES);
        expect(alert).not.toHaveTextContent(/unavailable right now/);
        expect(FakeEventSource.instances).toHaveLength(0);
      },
    );

    it('keeps the M0 words for a reason this page does not know', async () => {
      const user = show(snapshot(0));
      server.command = () => refused(503, 'service_unavailable', 'prices_changed');

      await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
      await user.click(screen.getByRole('button', { name: 'Investigate' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(NOT_STARTED);
      expect(alert).not.toHaveTextContent(/price/i);
    });

    it('never says prices for a cancel', async () => {
      const user = show(snapshot(4, 'gathering'));
      server.command = () => refused(503, 'service_unavailable', 'prices_not_set');

      await user.click(screen.getByRole('button', { name: 'Cancel run' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(NOT_KNOWN);
      expect(alert).not.toHaveTextContent(/price/i);
    });
  });

  it.each([
    ['a question', snapshot(0), 'Investigate'],
    ['a retry', snapshot(1, 'interrupted'), 'Retry run'],
    ['a cancel', snapshot(4, 'gathering'), 'Cancel run'],
  ] as const)('says the result of %s is not known after a 500', async (_what, first, control) => {
    const user = show(first);
    server.command = () => refused(500, 'internal_error');

    if (control === 'Investigate') {
      await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    }
    await user.click(activity().getByRole('button', { name: control }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(SERVER_ERROR);
    expect(alert).toHaveTextContent(/^Warning: Result not known\./);
    expect(alert).not.toHaveTextContent(/did not work|nothing was/i);
  });

  it.each([
    ['Investigate', null, 'Starting…'],
    ['Cancel run', 'gathering', 'Cancelling…'],
    ['Retry run', 'interrupted', 'Retrying…'],
  ] as const)(
    '"%s" says what it does while it waits, and keeps the focus',
    async (name, status, words) => {
      const user = show(status === null ? snapshot(0) : snapshot(4, status));
      const answer = Promise.withResolvers<[number, unknown]>();
      server.command = () => answer.promise;
      await type(user, name);

      await user.click(activity().getByRole('button', { name }));

      const button = await activity().findByRole('button', { name: words });
      expect(button).toHaveFocus();
      expect(button).toHaveAttribute('aria-disabled', 'true');
      await act(async () => {
        answer.resolve(refused(409, 'conflict'));
        await answer.promise;
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /^Information: The run changed in the meantime\.$/,
      );
    },
  );

  describe('before a sign-out', () => {
    const DRAFT = {
      schemaVersion: 1,
      catalogVersion: '2026.12',
      surfaceId: 'case-view',
      rev: 0,
      root: 'reply',
      elements: {
        reply: {
          id: 'reply',
          type: 'DraftEditor',
          v: 1,
          props: {
            title: 'Reply to customer',
            action: { actionId: 'sendReply', args: { body: 'Hello.' } },
          },
        },
      },
      state: {},
    } as const;

    function showSignedIn(first: SessionSnapshot) {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      server.current = first;
      server.command = (request) =>
        request.path.endsWith('/sign-out') ? refused(500, 'internal_error') : accepted();
      render(
        <QueryClientProvider client={client}>
          <ThemeProvider initial={null}>
            <SessionBoundary>
              <SignOutProvider>
                <AccountMenu />
                <Investigation sessionId={sessionId} snapshot={first} caseRecord={caseRecord} />
              </SignOutProvider>
            </SessionBoundary>
          </ThemeProvider>
        </QueryClientProvider>,
      );
      return userEvent.setup();
    }

    const signOut = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByRole('button', { name: 'Account: Tier 1 agent' }));
      await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    };

    it('names the text of the question field, and no lost text once it is empty', async () => {
      const LOST = 'Text you have not sent will be lost.';
      const user = showSignedIn(snapshot(0));
      const field = screen.getByLabelText('Question for the agent');

      await user.type(field, 'Why is it late?');
      await signOut(user);
      expect(screen.getByRole('dialog', { name: 'Sign out?' })).toHaveTextContent(LOST);
      await user.click(screen.getByRole('button', { name: 'Stay' }));
      expect(field).toHaveValue('Why is it late?');

      await user.clear(field);
      await signOut(user);
      const question = screen.getByRole('dialog', { name: 'Sign out?' });
      expect(question).not.toHaveTextContent(LOST);
      expect(commands()).toEqual([]);
      await user.click(within(question).getByRole('button', { name: 'Sign out' }));
      await waitFor(() => {
        expect(commands().map((request) => request.path)).toEqual(['/api/v1/auth/sign-out']);
      });
    });

    const FORM: Surface = {
      ...DRAFT,
      root: 'facts',
      elements: {
        facts: {
          id: 'facts',
          type: 'Form',
          v: 1,
          props: {
            title: 'Missing facts',
            statePath: '/facts',
            fields: [{ kind: 'text', name: 'hub', label: 'Hub' }],
          },
        },
      },
    };

    it.each<[string, Surface]>([
      ['a reply draft', DRAFT],
      ['a form', FORM],
    ])('asks first while the case view holds %s', async (_what, surface) => {
      const user = showSignedIn(snapshot(1, 'awaiting_user', { surface }));

      await signOut(user);

      expect(screen.getByRole('dialog', { name: 'Sign out?' })).toHaveTextContent(
        'Text you have not sent will be lost.',
      );
    });
  });

  it('explains a conflict', async () => {
    const user = show(snapshot(0));
    server.command = () => refused(409, 'conflict');

    await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    await user.click(screen.getByRole('button', { name: 'Investigate' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The run changed in the meantime.');
  });

  it.each([
    ['Cancel run', 'gathering', 'cancel'],
    ['Retry run', 'interrupted', 'retry'],
  ] as const)('sends "%s" for the current run', async (name, status, verb) => {
    const user = show(snapshot(4, status));
    server.command = () => [200, { run }];

    await user.click(activity().getByRole('button', { name }));

    await waitFor(() => {
      expect(commands().map((request) => request.path)).toEqual([`/api/v1/runs/${runId}/${verb}`]);
    });
  });

  /** Two clicks before React draws the page again, so no `disabled` stops the second one. */
  const clickTwice = (name: string) => {
    const control = activity().getByRole('button', { name });
    act(() => {
      control.click();
      control.click();
    });
  };
  const type = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    if (name === 'Investigate') {
      await user.type(screen.getByLabelText('Question for the agent'), 'Why?');
    }
  };

  describe.each([
    ['Investigate', null, `/api/v1/sessions/${sessionId}/messages`],
    ['Cancel run', 'gathering', `/api/v1/runs/${runId}/cancel`],
    ['Retry run', 'interrupted', `/api/v1/runs/${runId}/retry`],
  ] as const)('two fast clicks on "%s"', (name, status, path) => {
    const first = status === null ? snapshot(0) : snapshot(4, status);

    it('send one request and show no conflict', async () => {
      const user = show(first);
      const answers: [number, unknown][] = [
        name === 'Investigate' ? accepted() : [200, { run }],
        refused(409, 'conflict'),
      ];
      server.command = () => answers.shift() ?? [500, {}];
      await type(user, name);

      clickTwice(name);

      // Long enough for every answer to be drawn: what must not appear has nothing to wait for.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
      expect(commands().map((request) => request.path)).toEqual([path]);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('leave the button usable after an error', async () => {
      const user = show(first);
      server.command = () => refused(500, 'internal_error');
      await type(user, name);

      clickTwice(name);
      expect(await screen.findByRole('alert')).toHaveTextContent(SERVER_ERROR);
      expect(commands()).toHaveLength(1);
      await user.click(activity().getByRole('button', { name }));

      await waitFor(() => {
        expect(commands()).toHaveLength(2);
      });
    });
  });

  it('cancels while a start waits for its answer, and can start again after that answer', async () => {
    const user = show(snapshot(4, 'interrupted'));
    const start = Promise.withResolvers<[number, unknown]>();
    server.command = ({ path }) =>
      path.endsWith('/messages') ? start.promise : refused(500, 'internal_error');
    const starts = () => commands().filter(({ path }) => path.endsWith('/messages'));
    await type(user, 'Investigate');

    await user.click(activity().getByRole('button', { name: 'Investigate' }));
    await user.click(activity().getByRole('button', { name: 'Cancel run' }));
    await waitFor(() => {
      expect(commands().map(({ path }) => path)).toContain(`/api/v1/runs/${runId}/cancel`);
    });
    expect(starts()).toHaveLength(1);
    await act(async () => {
      start.resolve(refused(500, 'internal_error'));
      await start.promise;
    });

    await waitFor(async () => {
      await user.click(activity().getByRole('button', { name: 'Investigate' }));
      expect(starts()).toHaveLength(2);
    });
    const ids = starts().map(({ body }) => StartRunRequest.parse(body).clientMsgId);
    expect(new Set(ids).size).toBe(1);
  });

  it('shows the failure of a failed run', () => {
    show(
      snapshot(2, 'failed', {
        activity: [
          {
            seq: 2,
            event: {
              type: 'run.error',
              payload: { runId, code: 'timeout', message: 'The run took too long.' },
            },
          },
        ],
      }),
    );

    expect(screen.getByText('The run took too long.')).toBeInTheDocument();
  });

  it('shows streamed activity, messages and the case view', () => {
    show(
      snapshot(1, 'gathering', {
        messages: [
          {
            id: `msg_${'c'.repeat(32)}`,
            runId,
            role: 'user',
            content: 'Why is it late?',
            createdAt: '2026-12-02T10:00:00.000Z',
          },
        ],
      }),
    );
    expect(
      screen.getByText(
        'The agent is building the case view. Nothing is shown until the server accepts it.',
      ),
    ).toBeInTheDocument();
    const [source] = FakeEventSource.instances;

    act(() => {
      source?.open();
      source?.send(2, events.phase);
      source?.send(3, events.text);
      source?.send(4, {
        type: 'surface.snapshot',
        payload: {
          rev: 0,
          surface: {
            schemaVersion: 1,
            catalogVersion: '2026.12',
            surfaceId: 'case-view',
            rev: 0,
            root: 'title',
            elements: {
              title: { id: 'title', type: 'Heading', v: 1, props: { text: 'Evidence' } },
            },
            state: {},
          },
        },
      });
    });

    expect(screen.getByTestId('investigation')).toHaveAttribute('data-connection', 'live');
    expect(screen.getByRole('status', { name: 'Connection' })).toBeEmptyDOMElement();
    expect(screen.getByRole('list', { name: 'Phase list' })).toHaveTextContent(
      'Gathering case facts',
    );
    expect(screen.getByText('Looking.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Latest run' })).toHaveTextContent('Why is it late?');
    expect(screen.getByRole('heading', { name: 'Evidence' })).toBeInTheDocument();
    expect(screen.getByTestId('investigation')).toHaveAttribute('data-last-seq', '4');
  });
});
