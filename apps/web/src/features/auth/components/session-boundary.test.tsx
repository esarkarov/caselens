import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
  useMutation,
  useQuery,
} from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiSend } from '@/shared/api-client';
import { openEventSource } from '@/shared/sse/open-event-source';

import { announceSignOut } from '../api/session-channel';
import { useSessionControl } from '../hooks/use-session-control';
import { useSignIn } from '../hooks/use-sign-in';
import { useUnsentWarning } from '../hooks/use-unsent-warning';
import type { SessionEndReason } from '../models/session-end-reason';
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

/** Opens the question; "Sign out" in it is what signs out. */
const askToSignOut = () => {
  act(() => {
    screen.getByRole('button', { name: 'Sign out' }).click();
  });
};
const confirmSignOut = () => {
  within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign out' }).click();
};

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
      askToSignOut();
      act(confirmSignOut);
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
          // Hidden behind the open dialog; a mutation may still be on its way.
          screen.getByRole('button', { name: 'Send', hidden: true }).click();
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
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The server did not confirm that you are signed out.',
      );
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

  describe('at the moment it leaves', () => {
    const refuseAll = () => {
      server.me = () => refused(401, 'unauthenticated');
      server.other = () => refused(401, 'unauthenticated');
    };
    const click = (name: string) => {
      screen.getByRole('button', { name }).click();
    };
    const restore = () => {
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    };

    it.each<readonly [string, SessionEndReason, (client: QueryClient) => unknown]>([
      [
        'a 401 of a query',
        'ended',
        (client) => {
          refuseAll();
          return client.invalidateQueries({ queryKey: ['cases'] });
        },
      ],
      [
        'a 401 of a mutation',
        'ended',
        () => {
          refuseAll();
          click('Send');
        },
      ],
      ['a sign-out here', 'signed_out', confirmSignOut],
      [
        'a sign-out in another tab',
        'signed_out',
        () => {
          announceSignOut();
        },
      ],
      [
        'a restored page whose session is over',
        'ended',
        () => {
          refuseAll();
          restore();
        },
      ],
      [
        'a restored page of someone else',
        'user_changed',
        () => {
          server.me = () => [200, me(globalThis.crypto.randomUUID())];
          restore();
        },
      ],
    ])('%s has already taken everything off the page', async (_, reason, end) => {
      server.signOut = () => Promise.resolve([200, {}]);
      const client = show(
        <SignOutProvider>
          <CaseData />
          <Command />
          <SignOutButton />
        </SignOutProvider>,
      );
      await caseShown();
      await waitFor(() => {
        expect(client.getQueryData(['navigation', 'me'])).toBeDefined();
      });
      const stream = openEventSource('/sessions/s/events?after=0');
      document.title = 'HG-1001 · CaseLens';
      const found = () => ({
        caseText: screen.queryByText('HG-1001: a customer'),
        queries: client.getQueryCache().getAll().length,
        mutations: client.getMutationCache().getAll().length,
        stream: stream.readyState,
        title: document.title,
      });
      const nothing = { caseText: null, queries: 0, mutations: 0, stream: 2, title: 'CaseLens' };
      const seen: unknown[] = [];
      left.mockImplementationOnce((why) => {
        seen.push([why, found()]);
      });
      if (end === confirmSignOut) askToSignOut();

      await act(async () => {
        await end(client);
      });
      await waitFor(() => {
        expect(seen).toEqual([[reason, nothing]]);
      });

      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(found()).toEqual(nothing);
      expect(left).toHaveBeenCalledOnce();
    });
  });

  describe('its listeners', () => {
    /** Counts what is still listening. */
    function counting(client: QueryClient) {
      const active = { queries: 0, mutations: 0, tabs: 0, pages: 0 };
      const count = (what: keyof typeof active, stop: () => void) => {
        active[what] += 1;
        return () => {
          active[what] -= 1;
          stop();
        };
      };
      const queries = client.getQueryCache();
      const mutations = client.getMutationCache();
      const onQuery = queries.subscribe.bind(queries);
      const onMutation = mutations.subscribe.bind(mutations);
      vi.spyOn(queries, 'subscribe').mockImplementation((listener) =>
        count('queries', onQuery(listener)),
      );
      vi.spyOn(mutations, 'subscribe').mockImplementation((listener) =>
        count('mutations', onMutation(listener)),
      );
      const Real = globalThis.BroadcastChannel;
      vi.stubGlobal(
        'BroadcastChannel',
        class extends Real {
          constructor(name: string) {
            super(name);
            active.tabs += 1;
          }
          override close() {
            active.tabs -= 1;
            super.close();
          }
        },
      );
      const add = window.addEventListener.bind(window);
      const remove = window.removeEventListener.bind(window);
      const pages = new Set<unknown>();
      const added = vi
        .spyOn(window, 'addEventListener')
        .mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
          if (type === 'pageshow') pages.add(listener);
          active.pages = pages.size;
          add(type, listener);
        });
      const removed = vi
        .spyOn(window, 'removeEventListener')
        .mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
          if (type === 'pageshow') pages.delete(listener);
          active.pages = pages.size;
          remove(type, listener);
        });
      return {
        active,
        restore: () => {
          added.mockRestore();
          removed.mockRestore();
        },
      };
    }

    it.each([
      ['as in production', false],
      ['in React Strict Mode', true],
    ])('are one of each kind, and none after the page is gone, %s', async (_, strict) => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const { active, restore } = counting(client);
      try {
        const page = render(
          <QueryClientProvider client={client}>
            <SessionBoundary>
              <CaseData />
            </SessionBoundary>
          </QueryClientProvider>,
          { reactStrictMode: strict },
        );
        await caseShown();
        expect(active).toEqual({ queries: 1, mutations: 1, tabs: 1, pages: 1 });

        page.unmount();
        expect(active).toEqual({ queries: 0, mutations: 0, tabs: 0, pages: 0 });
      } finally {
        restore();
      }
    });

    it('ask once for a restored page and leave once, also in React Strict Mode', async () => {
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, staleTime: 30_000 } },
      });
      render(
        <QueryClientProvider client={client}>
          <SessionBoundary>
            <CaseData />
          </SessionBoundary>
        </QueryClientProvider>,
        { reactStrictMode: true },
      );
      await caseShown();
      await waitFor(() => {
        expect(client.getQueryData(['navigation', 'me'])).toBeDefined();
      });
      server.requests = [];

      pageShow(true);
      await waitFor(() => {
        expect(screen.getByText('HG-1001: a customer')).toBeVisible();
      });
      expect(server.requests).toEqual(['GET /api/v1/me']);

      server.other = () => refused(401, 'unauthenticated');
      await act(() => client.invalidateQueries({ queryKey: ['cases'] }));
      await waitFor(() => {
        expect(left.mock.calls).toEqual([['ended']]);
      });
    });
  });

  it('warns of unsent text until the last field that holds some is empty', async () => {
    const answers: boolean[] = [];
    function Field({ name }: Readonly<{ name: string }>) {
      const [unsent, setUnsent] = useState(true);
      useUnsentWarning(unsent);
      return (
        <button
          type="button"
          onClick={() => {
            setUnsent(false);
          }}
        >
          Empty {name}
        </button>
      );
    }
    function Ask() {
      const { hasUnsent } = useSessionControl();
      return (
        <button
          type="button"
          onClick={() => {
            answers.push(hasUnsent());
          }}
        >
          Ask
        </button>
      );
    }
    show(
      <>
        <CaseData />
        <Field name="question" />
        <Field name="reply" />
        <Ask />
      </>,
    );
    await caseShown();

    for (const name of ['Ask', 'Empty question', 'Ask', 'Empty reply', 'Ask']) {
      act(() => {
        screen.getByRole('button', { name }).click();
      });
    }

    expect(answers).toEqual([true, true, false]);
  });

  describe('back from the back-forward cache', () => {
    it('stays cleared when the session ends before the answer about the restored page', async () => {
      const client = show();
      await caseShown();
      let answer: () => void = () => undefined;
      vi.mocked(fetch).mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            answer = () => {
              resolve(
                new Response(JSON.stringify(me(userId)), {
                  status: 200,
                  headers: { 'content-type': 'application/json' },
                }),
              );
            };
          }),
      );
      pageShow(true);
      expect(screen.getByRole('status')).toHaveTextContent('Checking your session…');

      announceSignOut();
      await waitFor(() => {
        expect(left.mock.calls).toEqual([['signed_out']]);
      });
      await act(async () => {
        answer();
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      expect(screen.getByRole('status')).toHaveTextContent('You are signed out.');
      expect(screen.queryByText('HG-1001: a customer')).toBeNull();
      expect(client.getQueryCache().getAll()).toEqual([]);
      expect(left).toHaveBeenCalledOnce();
    });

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
