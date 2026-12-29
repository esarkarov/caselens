import type { SessionSnapshot } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionBoundary } from '@/features/auth';

import { workspaceKeys } from '../api/session-reads';
import { FakeEventSource, events, sessionId, snapshot } from '../testing/fake-event-source';
import { useSessionStream } from './use-session-stream';

// The clearing ends with a document load, which jsdom does not do.
vi.mock('@/features/auth/utils/leave-page', () => ({ leavePage: vi.fn() }));

const surface = {
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 0,
  root: 'title',
  elements: { title: { id: 'title', type: 'Heading', v: 1, props: { text: 'Evidence' } } },
  state: {},
} as const;

const server: { status: number; body: SessionSnapshot; requests: string[] } = {
  status: 200,
  body: snapshot(0),
  requests: [],
};

function setup(first: SessionSnapshot) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  // Only the render option double-invokes effects; a <StrictMode> nested in a wrapper does not.
  const hook = renderHook((current: SessionSnapshot) => useSessionStream(sessionId, current), {
    wrapper,
    initialProps: first,
    reactStrictMode: true,
  });
  const open = () => FakeEventSource.instances.filter((source) => source.readyState !== 2);
  const only = () => {
    const [source, ...others] = open();
    if (!source || others.length > 0) throw new Error(`${String(open().length)} sources are open`);
    return source;
  };
  return { client, hook, open, only };
}

describe('useSessionStream', () => {
  beforeEach(() => {
    FakeEventSource.instances = [];
    server.status = 200;
    server.requests = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        server.requests.push(new URL(request.url).pathname);
        return Promise.resolve(
          new Response(JSON.stringify(server.body), {
            status: server.status,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('holds exactly one source on the same-origin stream under StrictMode', () => {
    const { only } = setup(snapshot(2, 'gathering'));

    expect(only().url).toBe(`/api/v1/sessions/${sessionId}/events?after=2`);
    expect(FakeEventSource.instances.length).toBeGreaterThan(1);
  });

  it('exposes the applied run, the surface and the connection', () => {
    const { hook, only } = setup(snapshot(2, 'gathering'));

    act(() => {
      only().open();
      only().send(3, events.text);
      only().send(4, { type: 'surface.snapshot', payload: { rev: 0, surface } });
    });

    expect(hook.result.current.status.connection).toBe('live');
    expect(hook.result.current.session).toMatchObject({ lastSeq: 4, texts: [{ seq: 3 }] });
    expect(hook.result.current.store.get()?.root).toBe('title');
  });

  it('closes the source and removes its listeners on unmount', () => {
    const { hook, only, open } = setup(snapshot(2, 'gathering'));
    const source = only();

    hook.unmount();

    expect(open()).toEqual([]);
    expect(source.listenerCount()).toBe(0);
  });

  it('refreshes the cached snapshot, and with it the messages, when the run settles', async () => {
    const { client, only, open } = setup(snapshot(2, 'gathering'));
    server.body = snapshot(3, 'awaiting_user', {
      messages: [
        {
          id: `msg_${'a'.repeat(32)}`,
          runId: null,
          role: 'agent',
          content: 'The case view is ready.',
          createdAt: '2026-12-02T10:00:01.000Z',
        },
      ],
    });

    act(() => {
      only().send(3, events.finished);
    });

    await waitFor(() => {
      expect(
        client.getQueryData<SessionSnapshot>(workspaceKeys.snapshot(sessionId))?.messages,
      ).toHaveLength(1);
    });
    expect(server.requests).toEqual([`/api/v1/sessions/${sessionId}/snapshot`]);
    expect(open()).toEqual([]);
  });

  it('reports a signed-out session when the browser gives up and the snapshot answers 401', async () => {
    const { hook, only } = setup(snapshot(2, 'gathering'));
    server.status = 401;

    act(() => {
      only().fail();
    });

    await waitFor(() => {
      expect(hook.result.current.status.connection).toBe('signed_out');
    });
  });

  it('runs the clearing of the signed-in pages, once, when the stream finds the session gone', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <SessionBoundary>{children}</SessionBoundary>
      </QueryClientProvider>
    );
    renderHook(() => useSessionStream(sessionId, snapshot(2, 'gathering')), { wrapper });
    const [source] = FakeEventSource.instances;
    act(() => {
      client.setQueryData(workspaceKeys.snapshot(sessionId), snapshot(2, 'gathering'));
    });
    server.status = 401;

    act(() => {
      source?.fail();
    });

    expect(await screen.findByRole('status')).toHaveTextContent('Your session ended.');
    expect(FakeEventSource.instances.every((opened) => opened.readyState === 2)).toBe(true);
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it.each([
    ['accepted a run', true, true],
    ['started nothing', false, false],
  ])(
    'when the server %s, a stream that breaks before the first event is trouble: %s',
    async (_what, runStarted, trouble) => {
      const { hook, open, only } = setup(snapshot(5, 'awaiting_user'));
      server.body = snapshot(6, 'queued');
      act(() => {
        hook.result.current.commanded(runStarted);
      });
      await waitFor(() => {
        expect(open()).toHaveLength(1);
      });
      act(() => {
        only().drop();
      });
      expect(hook.result.current.status.connection === 'reconnecting').toBe(trouble);
    },
  );

  it('starts following when a newer snapshot shows an active run', () => {
    const { hook, only, open } = setup(snapshot(5, 'awaiting_user'));
    expect(open()).toEqual([]);

    hook.rerender(snapshot(7, 'gathering'));

    expect(only().url).toContain('after=5');
  });
});
