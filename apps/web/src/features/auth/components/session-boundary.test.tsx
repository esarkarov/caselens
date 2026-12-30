import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiSend } from '@/shared/api-client';
import { openEventSource } from '@/shared/sse/open-event-source';

import { announceSignOut } from '../api/session-channel';
import { useSignIn } from '../hooks/use-sign-in';
import { leavePage } from '../utils/leave-page';
import { SessionBoundary } from './session-boundary';
import { SignOutProvider, useSignOutRequest } from './sign-out';

vi.mock('../utils/leave-page', () => ({ leavePage: vi.fn() }));
const left = vi.mocked(leavePage);

const organizationId = globalThis.crypto.randomUUID();
const me = (userId: string) => ({
  principal: { userId, organizationId, role: 'manager' },
  organization: { id: organizationId, name: 'Harbor Goods', slug: 'harbor' },
});

type Answer = readonly [number, unknown] | 'no answer';
const server: {
  me: () => Answer;
  other: () => Answer;
  signOut: () => Promise<Answer>;
  requests: string[];
} = {
  me: () => [200, {}],
  other: () => [200, {}],
  signOut: () => Promise.resolve([200, {}]),
  requests: [],
};
const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'no', requestId: 'r' } },
];

class StubEventSource {
  static instances: StubEventSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    StubEventSource.instances.push(this);
  }
  addEventListener(): void {}
  removeEventListener(): void {}
  close(): void {
    this.readyState = 2;
  }
}

const stringSchema = { parse: (body: unknown) => JSON.stringify(body) };

function CaseData() {
  const found = useQuery({
    queryKey: ['cases', 'detail'],
    queryFn: ({ signal }) => apiGet('/cases/case_a', stringSchema, { signal }),
  });
  return <p>{found.data === undefined ? 'Loading the case…' : 'HG-1001: a customer'}</p>;
}

function Command() {
  const command = useMutation({
    mutationFn: () => apiSend('POST', '/sessions/s/messages', {}, stringSchema),
  });
  return (
    <button
      type="button"
      onClick={() => {
        command.mutate();
      }}
    >
      Send
    </button>
  );
}

function SignInAttempt() {
  const signIn = useSignIn();
  return (
    <button
      type="button"
      onClick={() => {
        signIn.mutate({ email: 'manager@harbor.example', password: 'not-the-password' });
      }}
    >
      Try
    </button>
  );
}

function SignOutButton() {
  const { request } = useSignOutRequest();
  return (
    <button
      type="button"
      onClick={(event) => {
        request(event.currentTarget);
      }}
    >
      Sign out
    </button>
  );
}

function show(
  children = <CaseData />,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <QueryClientProvider client={client}>
      <SessionBoundary>{children}</SessionBoundary>
    </QueryClientProvider>,
  );
  return client;
}

const caseShown = () => screen.findByText('HG-1001: a customer');
const pageShow = (persisted: boolean) => {
  act(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
  });
};

describe('SessionBoundary', () => {
  const userId = globalThis.crypto.randomUUID();

  beforeEach(() => {
    left.mockClear();
    server.requests = [];
    server.me = () => [200, me(userId)];
    server.other = () => [200, { subject: 'a customer' }];
    StubEventSource.instances = [];
    document.cookie = `caselens-csrf=${globalThis.crypto.randomUUID()}`;
    vi.stubGlobal('EventSource', StubEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const path = new URL(request.url).pathname;
        server.requests.push(`${request.method} ${path}`);
        const respond = (answer: Answer) => {
          if (answer === 'no answer') return Promise.reject(new TypeError('Failed to fetch'));
          return Promise.resolve(
            new Response(JSON.stringify(answer[1]), {
              status: answer[0],
              headers: { 'content-type': 'application/json' },
            }),
          );
        };
        if (path === '/api/v1/auth/sign-out') return server.signOut().then(respond);
        return respond(path === '/api/v1/me' ? server.me() : server.other());
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'caselens-csrf=; max-age=0';
  });

  it('clears everything at once when a query answers 401, and says the session ended', async () => {
    const client = show();
    await caseShown();
    const stream = openEventSource('/sessions/s/events?after=0');

    server.other = () => refused(401, 'unauthenticated');
    await act(() => client.invalidateQueries({ queryKey: ['cases'] }));

    expect(await screen.findByRole('status')).toHaveTextContent('Your session ended.');
    expect(screen.queryByText('HG-1001: a customer')).toBeNull();
    expect(stream.readyState).toBe(2);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(left.mock.calls).toEqual([['ended']]);
  });

  it('says nothing about a session when nobody was signed in here, and clears all the same', async () => {
    server.me = () => refused(401, 'unauthenticated');
    server.other = () => refused(401, 'unauthenticated');
    const client = show();

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['not_signed_in']]);
    });
    expect(screen.getByRole('status')).toHaveTextContent(/^Opening the sign-in page…$/);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('says the session ended when the person was confirmed before they left the app and came back', async () => {
    server.me = () => refused(401, 'unauthenticated');
    server.other = () => refused(401, 'unauthenticated');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['navigation', 'me'], me(userId));
    show(<CaseData />, client);

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['ended']]);
    });
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('clears once when several requests answer 401 together', async () => {
    const client = show(
      <>
        <CaseData />
        <Command />
      </>,
    );
    await caseShown();

    server.me = () => refused(401, 'unauthenticated');
    server.other = () => refused(401, 'unauthenticated');
    await act(async () => {
      screen.getByRole('button', { name: 'Send' }).click();
      await client.invalidateQueries();
    });

    await waitFor(() => {
      expect(left).toHaveBeenCalled();
    });
    expect(left).toHaveBeenCalledOnce();
  });

  it('clears when a mutation answers 401', async () => {
    const client = show(
      <>
        <CaseData />
        <Command />
      </>,
    );
    await caseShown();
    server.other = () => refused(401, 'unauthenticated');

    act(() => {
      screen.getByRole('button', { name: 'Send' }).click();
    });

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['ended']]);
    });
    expect(screen.queryByText('HG-1001: a customer')).toBeNull();
    expect(client.getMutationCache().getAll()).toEqual([]);
  });

  it('leaves a wrong password to the sign-in form: nothing is cleared and nothing navigates', async () => {
    const client = show(
      <>
        <CaseData />
        <SignInAttempt />
      </>,
    );
    await caseShown();
    server.other = () => refused(401, 'unauthenticated');

    act(() => {
      screen.getByRole('button', { name: 'Try' }).click();
    });

    await waitFor(() => {
      expect(server.requests).toContain('POST /api/v1/auth/sign-in/email');
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(left).not.toHaveBeenCalled();
    expect(screen.getByText('HG-1001: a customer')).toBeInTheDocument();
    expect(client.getQueryData(['cases', 'detail'])).toBeDefined();
  });

  it.each([
    ['a 403', refused(403, 'forbidden')],
    ['a 500', refused(500, 'internal_error')],
    ['no answer', 'no answer' as const],
  ])('clears nothing for %s', async (_, answer) => {
    const client = show();
    await caseShown();
    server.other = () => answer;

    await act(() => client.invalidateQueries({ queryKey: ['cases'] }));

    expect(left).not.toHaveBeenCalled();
    expect(screen.getByText('HG-1001: a customer')).toBeInTheDocument();
  });

  describe('while a sign-out waits for its answer', () => {
    let answerSignOut: (answer: Answer) => void;
    let told: unknown[];
    let otherTab: BroadcastChannel;
    const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    beforeEach(() => {
      told = [];
      otherTab = new BroadcastChannel('caselens-auth');
      otherTab.onmessage = (event: MessageEvent) => told.push(event.data);
      server.signOut = () =>
        new Promise((resolve) => {
          answerSignOut = resolve;
        });
    });
    afterEach(() => {
      otherTab.close();
    });

    async function signingOut() {
      const client = show(
        <SignOutProvider>
          <CaseData />
          <Command />
          <SignOutButton />
        </SignOutProvider>,
      );
      await caseShown();
      act(() => {
        screen.getByRole('button', { name: 'Sign out' }).click();
      });
      await waitFor(() => {
        expect(server.requests).toContain('POST /api/v1/auth/sign-out');
      });
      return client;
    }

    it.each([
      [
        'a query',
        async (client: QueryClient) => {
          await client.invalidateQueries({ queryKey: ['cases'] });
        },
      ],
      [
        'a mutation',
        () => {
          screen.getByRole('button', { name: 'Send' }).click();
        },
      ],
      [
        'the check of a restored page',
        () => {
          window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        },
      ],
    ])('takes a 401 from %s as its confirmation, once', async (_, ask) => {
      const client = await signingOut();
      server.me = () => refused(401, 'unauthenticated');
      server.other = () => refused(401, 'unauthenticated');

      await act(async () => {
        await ask(client);
      });

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
      expect(screen.getByRole('status')).toHaveTextContent('You are signed out.');
      expect(screen.queryByText('HG-1001: a customer')).toBeNull();
      await waitFor(() => {
        expect(told).toEqual(['signed-out']);
      });

      answerSignOut([200, {}]);
      await settled();
      expect(told).toEqual(['signed-out']);
      expect(left).toHaveBeenCalledOnce();
    });

    it('says that the session ended, and tells no other tab, once the sign-out has failed', async () => {
      const client = await signingOut();
      await act(async () => {
        answerSignOut(refused(500, 'internal_error'));
        await Promise.resolve();
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('Not signed out:');
      expect(left).not.toHaveBeenCalled();

      server.other = () => refused(401, 'unauthenticated');
      await act(() => client.invalidateQueries({ queryKey: ['cases'] }));

      expect(left.mock.calls).toEqual([['ended']]);
      await settled();
      expect(told).toEqual([]);
    });
  });

  it('clears when another tab signed out, without a request of its own', async () => {
    const client = show();
    await caseShown();
    const before = server.requests.length;

    announceSignOut();

    await waitFor(() => {
      expect(left.mock.calls).toEqual([['signed_out']]);
    });
    expect(screen.queryByText('HG-1001: a customer')).toBeNull();
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(server.requests).toHaveLength(before);
  });

  describe('back from the back-forward cache', () => {
    it('hides the page before it asks the server, then shows it again for the same person', async () => {
      show();
      await caseShown();
      let answer: (value: readonly [number, unknown]) => void = () => undefined;
      vi.mocked(fetch).mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            answer = ([status, body]) => {
              resolve(
                new Response(JSON.stringify(body), {
                  status,
                  headers: { 'content-type': 'application/json' },
                }),
              );
            };
          }),
      );

      pageShow(true);

      expect(screen.getByText('HG-1001: a customer')).not.toBeVisible();
      expect(screen.getByRole('status')).toHaveTextContent('Checking your session…');
      await act(async () => {
        answer([200, me(userId)]);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(screen.getByText('HG-1001: a customer')).toBeVisible();
      expect(left).not.toHaveBeenCalled();
    });

    it.each([
      ['the same person', () => [200, me(userId)] as const, 'shown'],
      ['no answer', () => 'no answer' as const, 'hidden'],
      ['a 503', () => refused(503, 'service_unavailable'), 'hidden'],
    ])(
      'asks once, at once, and leaves the cache as it was: %s',
      async (_, answer: () => Answer, then) => {
        const client = show(
          <CaseData />,
          new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } }),
        );
        await caseShown();
        await waitFor(() => {
          expect(client.getQueryData(['navigation', 'me'])).toBeDefined();
        });
        const cached = () =>
          client
            .getQueryCache()
            .getAll()
            .map(({ queryKey, state }) => ({ queryKey, state }));
        const before = cached();
        server.requests = [];
        server.me = answer;

        pageShow(true);

        expect(server.requests).toEqual(['GET /api/v1/me']);
        await waitFor(() => {
          expect(screen.queryByText('Checking your session…')).toBeNull();
        });
        if (then === 'shown') expect(screen.getByText('HG-1001: a customer')).toBeVisible();
        else expect(screen.getByText('HG-1001: a customer')).not.toBeVisible();
        expect(server.requests).toEqual(['GET /api/v1/me']);
        expect(cached()).toEqual(before);
      },
    );

    it('says that it could not check when the browser is offline, and does not wait', async () => {
      show();
      await caseShown();
      server.me = () => 'no answer';
      onlineManager.setOnline(false);
      try {
        pageShow(true);

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'Could not check your session. Reload the page.',
        );
      } finally {
        act(() => {
          onlineManager.setOnline(true);
        });
      }
    });

    it('clears when the session has ended', async () => {
      const client = show();
      await caseShown();
      server.me = () => refused(401, 'unauthenticated');

      pageShow(true);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['ended']]);
      });
      expect(screen.queryByText('HG-1001: a customer')).toBeNull();
      expect(client.getQueryCache().getAll()).toEqual([]);
    });

    it('says nothing about a session when nobody was confirmed before the page was left', async () => {
      server.me = () => 'no answer';
      server.other = () => 'no answer';
      show();
      await waitFor(() => {
        expect(server.requests).toHaveLength(2);
      });
      server.me = () => refused(401, 'unauthenticated');

      pageShow(true);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['not_signed_in']]);
      });
    });

    it('clears and loads the page again when someone else is signed in now', async () => {
      const client = show();
      await caseShown();
      await waitFor(() => {
        expect(server.requests).toContain('GET /api/v1/me');
      });
      server.me = () => [200, me(globalThis.crypto.randomUUID())];

      pageShow(true);

      await waitFor(() => {
        expect(left.mock.calls).toEqual([['user_changed']]);
      });
      expect(screen.queryByText('HG-1001: a customer')).toBeNull();
      expect(client.getQueryCache().getAll()).toEqual([]);
    });

    it.each([
      ['no answer', 'no answer' as const],
      ['a 503', refused(503, 'service_unavailable')],
    ])('keeps the page hidden after %s and says what to do', async (_, answer) => {
      show();
      await caseShown();
      server.me = () => answer;

      pageShow(true);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not check your session. Reload the page.',
      );
      expect(screen.getByText('HG-1001: a customer')).not.toBeVisible();
      expect(left).not.toHaveBeenCalled();
    });

    it('does nothing for a page that was loaded, not restored', async () => {
      show();
      await caseShown();
      const before = server.requests.length;

      pageShow(false);

      expect(screen.getByText('HG-1001: a customer')).toBeVisible();
      expect(server.requests).toHaveLength(before);
    });
  });
});
