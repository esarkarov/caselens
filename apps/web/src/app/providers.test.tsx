import { HealthResponse } from '@caselens/contracts';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ApiContractError, ApiError, httpClient } from '@/shared/api';

import { Providers } from './providers';

type FetchMock = Mock<(input: Request) => Promise<Response>>;

const queryKey = ['healthz'];

function stubFetch(respond: (request: Request) => Promise<Response>): FetchMock {
  const fetchMock: FetchMock = vi.fn(respond);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderHealthQuery() {
  const client: { current?: QueryClient } = {};
  function Health() {
    client.current = useQueryClient();
    useQuery({
      queryKey,
      queryFn: ({ signal }) => httpClient.get('/healthz', HealthResponse, { signal }),
    });
    return null;
  }
  render(
    <Providers theme={null}>
      <Health />
    </Providers>,
  );
  return () => {
    if (client.current === undefined) {
      throw new Error('query client was not rendered');
    }
    return client.current;
  };
}

function queryState(getClient: () => QueryClient) {
  const state = getClient().getQueryState(queryKey);
  if (state === undefined) {
    throw new Error('query was not created');
  }
  return state;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('httpClient under Providers', () => {
  it('does not retry a contract mismatch', async () => {
    const fetchMock = stubFetch(() =>
      Promise.resolve(Response.json({ status: 'degraded' }, { status: 200 })),
    );

    const getClient = renderHealthQuery();

    await waitFor(() => {
      expect(queryState(getClient).status).toBe('error');
    });
    expect(queryState(getClient).error).toBeInstanceOf(ApiContractError);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retries an HTTP error once', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(new Response(null, { status: 503 })));

    const getClient = renderHealthQuery();

    await waitFor(
      () => {
        expect(queryState(getClient).status).toBe('error');
      },
      { timeout: 4000 },
    );
    expect(queryState(getClient).error).toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 429: the screen names the wait instead', async () => {
    const fetchMock = stubFetch(() =>
      Promise.resolve(
        Response.json(
          { error: { code: 'too_many_requests', message: 'Too many', requestId: 'req-1' } },
          { status: 429, headers: { 'retry-after': '30' } },
        ),
      ),
    );

    const getClient = renderHealthQuery();

    await waitFor(() => {
      expect(queryState(getClient).status).toBe('error');
    });
    expect(queryState(getClient).error).toMatchObject({ status: 429, retryAfterSeconds: 30 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not retry a 401: the session has ended, and a second ask cannot change that', async () => {
    const fetchMock = stubFetch(() => Promise.resolve(new Response(null, { status: 401 })));

    const getClient = renderHealthQuery();

    await waitFor(() => {
      expect(queryState(getClient).status).toBe('error');
    });
    expect(queryState(getClient).error).toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retries a network failure once, as before', async () => {
    const fetchMock = stubFetch(() => Promise.reject(new TypeError('Failed to fetch')));

    const getClient = renderHealthQuery();

    await waitFor(
      () => {
        expect(queryState(getClient).status).toBe('error');
      },
      { timeout: 4000 },
    );
    expect(queryState(getClient).error).toBeInstanceOf(TypeError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('aborts the request on cancellation and never retries it', async () => {
    const aborted: unknown[] = [];
    const fetchMock = stubFetch(
      (request) =>
        new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => {
            aborted.push(request.signal.reason);
            reject(request.signal.reason as Error);
          });
        }),
    );

    const getClient = renderHealthQuery();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    await getClient().cancelQueries({ queryKey });

    expect(aborted).toHaveLength(1);
    const state = queryState(getClient);
    expect(state.fetchStatus).toBe('idle');
    expect(state.status).toBe('pending');
    expect(state.error).toBeNull();
    expect(state.fetchFailureCount).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});
