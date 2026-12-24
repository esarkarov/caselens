import { HealthResponse } from '@caselens/contracts';
import axios, { getAdapter, isAxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ApiContractError as LeanApiContractError } from './contract-error';
import {
  ApiContractError,
  ApiError,
  apiFetch,
  apiGet,
  apiSend,
  isRequestNotVerified,
  tooManyRequestsWait,
} from './index';

type FetchMock = Mock<(input: Request, init?: RequestInit) => Promise<Response>>;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(response: Response): FetchMock {
  const fetchMock: FetchMock = vi.fn(() => Promise.resolve(response));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function stubFetchRejection(error: Error): FetchMock {
  const fetchMock: FetchMock = vi.fn(() => Promise.reject(error));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function stubFetchUntilAborted(): FetchMock {
  const fetchMock: FetchMock = vi.fn(
    (request) =>
      new Promise<Response>((_resolve, reject) => {
        request.signal.addEventListener('abort', () => {
          reject(request.signal.reason as Error);
        });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

/** A fresh response for every call: a mutation without a token cookie asks `/me` first. */
function stubFetchEach(respond: (request: Request) => Response): FetchMock {
  const fetchMock: FetchMock = vi.fn((request) => Promise.resolve(respond(request)));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentWith(fetchMock: FetchMock, method: string): Request {
  const found = fetchMock.mock.calls.find(([request]) => request.method === method);
  if (found === undefined) throw new Error(`no ${method} request was sent`);
  return found[0];
}

const setCsrfCookie = (token: string) => {
  document.cookie = `caselens-csrf=${token}; path=/`;
};

const clearCsrfCookie = () => {
  document.cookie = 'caselens-csrf=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
};

function requestOf(fetchMock: FetchMock): Request {
  const call = fetchMock.mock.calls[0];
  if (call === undefined) {
    throw new Error('fetch was not called');
  }
  return call[0];
}

function pathOf(request: Request): string {
  const url = new URL(request.url);
  expect(url.origin).toBe(globalThis.location.origin);
  return url.pathname;
}

const parseHealth = (body: unknown) => {
  if (typeof body === 'object' && body !== null && 'status' in body && body.status === 'ok') {
    return { status: 'ok' as const };
  }
  throw new Error('unexpected body');
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('transport', () => {
  it('uses the fetch adapter, although axios would pick xhr in jsdom by default', async () => {
    expect(getAdapter(axios.defaults.adapter).name).toBe('xhr');
    const open = vi.spyOn(XMLHttpRequest.prototype, 'open');
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await apiFetch('/healthz', parseHealth);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
  });

  it('adds no XSRF, user-agent or content-type header of its own', async () => {
    document.cookie = 'XSRF-TOKEN=from-cookie';
    const fetchMock = stubFetchEach(() => jsonResponse(200, { status: 'ok' }));

    await apiFetch('/healthz', parseHealth, { method: 'POST' });

    const headers = sentWith(fetchMock, 'POST').headers;
    expect(headers.has('x-xsrf-token')).toBe(false);
    expect(headers.has('user-agent')).toBe(false);
    expect(headers.has('content-type')).toBe(false);
    expect([...headers.keys()]).toEqual(['accept']);
    document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  });
});

describe('apiFetch', () => {
  it('calls the same-origin /api/v1 path and parses the body', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await expect(apiFetch('/healthz', parseHealth)).resolves.toEqual({ status: 'ok' });

    const request = requestOf(fetchMock);
    expect(pathOf(request)).toBe('/api/v1/healthz');
    expect(request.credentials).toBe('same-origin');
    expect(request.headers.get('accept')).toBe('application/json');
  });

  it('keeps same-origin credentials and forwards other request options', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await apiFetch('/healthz', parseHealth, {
      credentials: 'include',
      cache: 'no-store',
      headers: { accept: 'text/plain' },
    });

    const request = requestOf(fetchMock);
    expect(request.credentials).toBe('same-origin');
    expect(request.cache).toBe('no-store');
    expect(request.headers.get('accept')).toBe('text/plain');
  });

  it('throws ApiError carrying status and body on non-2xx responses', async () => {
    const envelope = { error: { code: 'not_found', message: 'missing', requestId: 'r1' } };
    stubFetch(jsonResponse(404, envelope));

    const failure = apiFetch('/missing', parseHealth);

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ status: 404, body: envelope });
  });

  it.each([
    ['45', 45],
    ['0', 0],
    [undefined, null],
    ['Wed, 23 Dec 2026 10:00:00 GMT', null],
    ['-5', null],
    ['1.5', null],
  ])('reads Retry-After %s on a 429 as %s seconds', async (header, seconds) => {
    stubFetch(
      new Response('{}', {
        status: 429,
        headers: {
          'content-type': 'application/json',
          ...(header === undefined ? {} : { 'retry-after': header }),
        },
      }),
    );
    await expect(apiFetch('/audit', parseHealth)).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: seconds,
    });
  });

  it('names the wait of a 429 in words, and nothing for any other error', () => {
    const limited = (seconds: number | null) => new ApiError(429, {}, seconds);
    expect(tooManyRequestsWait(limited(1))).toBe('in 1 second');
    expect(tooManyRequestsWait(limited(59))).toBe('in 59 seconds');
    expect(tooManyRequestsWait(limited(60))).toBe('in 1 minute');
    expect(tooManyRequestsWait(limited(61))).toBe('in 2 minutes');
    expect(tooManyRequestsWait(limited(null))).toBe('in a moment');
    expect(tooManyRequestsWait(limited(0))).toBe('in a moment');
    expect(tooManyRequestsWait(new ApiError(503, {}, 30))).toBeNull();
    expect(tooManyRequestsWait(new TypeError('Failed to fetch'))).toBeNull();
    expect(tooManyRequestsWait(undefined)).toBeNull();
  });

  it('reads only a reason the contract names, and keeps the code of an error with another', () => {
    const body = (reason: unknown) => ({
      error: { code: 'service_unavailable', message: 'Runs cannot start.', requestId: 'r', reason },
    });
    const known = new ApiError(503, body('prices_not_set'));
    expect(known).toMatchObject({ code: 'service_unavailable', reason: 'prices_not_set' });
    for (const reason of ['prices_changed', 7, undefined]) {
      expect(new ApiError(503, body(reason))).toMatchObject({
        code: 'service_unavailable',
        reason: null,
      });
    }
    expect(new ApiError(503, 'Service Unavailable').reason).toBeNull();
  });

  it('builds an ApiError with an empty body for a 4xx or 5xx without content', async () => {
    stubFetch(new Response('', { status: 401, headers: { 'content-type': 'application/json' } }));
    await expect(apiFetch('/me', parseHealth)).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: null,
      issues: [],
      body: '',
    });

    stubFetch(new Response(null, { status: 503 }));
    await expect(apiFetch('/healthz', parseHealth)).rejects.toMatchObject({
      name: 'ApiError',
      status: 503,
      code: null,
      body: '',
    });
  });

  it('rejects with the abort reason when the signal aborts, as fetch does', async () => {
    const fetchMock = stubFetchUntilAborted();
    const controller = new AbortController();

    const failure = apiFetch('/healthz', parseHealth, { signal: controller.signal });
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });
    controller.abort();

    const error = await failure.catch((e: unknown) => e);
    expect(error).toBe(controller.signal.reason);
    expect(error).toMatchObject({ name: 'AbortError' });
    expect(error).not.toBeInstanceOf(ApiError);
    expect(isAxiosError(error)).toBe(false);
  });

  it('does not call fetch when the signal is already aborted', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));
    const reason = new DOMException('stale', 'AbortError');

    await expect(
      apiFetch('/healthz', parseHealth, { signal: AbortSignal.abort(reason) }),
    ).rejects.toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rethrows the TypeError fetch rejects with on a network failure', async () => {
    const networkError = new TypeError('Failed to fetch');
    stubFetchRejection(networkError);

    await expect(apiFetch('/healthz', parseHealth)).rejects.toBe(networkError);
  });

  it('keeps a network failure a TypeError when fetch reports it through a cause', async () => {
    const socketError = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
    });
    stubFetchRejection(new TypeError('fetch failed', { cause: socketError }));

    const error = await apiFetch('/healthz', parseHealth).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TypeError);
    expect(isAxiosError(error)).toBe(false);
    expect((error as TypeError).cause).toBe(socketError);
  });
});

describe('apiGet', () => {
  it('parses a successful response with the given schema', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await expect(apiGet('/healthz', HealthResponse)).resolves.toEqual({ status: 'ok' });

    const request = requestOf(fetchMock);
    expect(pathOf(request)).toBe('/api/v1/healthz');
    expect(request.method).toBe('GET');
    expect(request.credentials).toBe('same-origin');
    expect(request.body).toBeNull();
    expect(request.headers.has('content-type')).toBe(false);
  });

  it('reads code and issues from an error envelope', async () => {
    const envelope = {
      error: {
        code: 'validation_failed',
        message: 'invalid query',
        requestId: 'req_1',
        issues: [{ path: 'limit', message: 'Too big' }],
      },
    };
    stubFetch(jsonResponse(400, envelope));

    const error = await apiGet('/cases', HealthResponse).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 400,
      code: 'validation_failed',
      issues: [{ path: 'limit', message: 'Too big' }],
      body: envelope,
    });
  });

  it('defaults issues to an empty array when the envelope has none', async () => {
    stubFetch(
      jsonResponse(404, { error: { code: 'not_found', message: 'missing', requestId: 'req_2' } }),
    );

    await expect(apiGet('/cases/cas_x', HealthResponse)).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      issues: [],
    });
  });

  it('keeps the status but no code for a JSON body that is not an envelope', async () => {
    const body = { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' };
    stubFetch(jsonResponse(401, body));

    await expect(apiGet('/me', HealthResponse)).rejects.toMatchObject({
      status: 401,
      code: null,
      issues: [],
      body,
    });
  });

  it('builds an ApiError from an empty or non-JSON body without throwing', async () => {
    stubFetch(new Response(null, { status: 502 }));
    await expect(apiGet('/healthz', HealthResponse)).rejects.toMatchObject({
      name: 'ApiError',
      status: 502,
      code: null,
      issues: [],
      body: '',
    });

    stubFetch(
      new Response('<html>Bad gateway</html>', {
        status: 502,
        headers: { 'content-type': 'text/html' },
      }),
    );
    await expect(apiGet('/healthz', HealthResponse)).rejects.toMatchObject({
      status: 502,
      code: null,
      body: '<html>Bad gateway</html>',
    });

    stubFetch(
      new Response('{not json', { status: 500, headers: { 'content-type': 'application/json' } }),
    );
    await expect(apiGet('/healthz', HealthResponse)).rejects.toMatchObject({
      name: 'ApiError',
      status: 500,
      code: null,
      body: '{not json',
    });
  });

  it('reports a schema mismatch as an ApiContractError, not an ApiError', async () => {
    stubFetch(jsonResponse(200, { status: 'degraded' }));

    const error = await apiGet('/healthz', HealthResponse).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiContractError);
    expect(error).not.toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ path: '/healthz' });
    expect((error as ApiContractError).cause).toBeDefined();
  });

  it('throws the same ApiContractError class that the lean module exports', async () => {
    stubFetch(jsonResponse(200, { status: 'degraded' }));

    const error = await apiGet('/healthz', HealthResponse).catch((e: unknown) => e);

    expect(ApiContractError).toBe(LeanApiContractError);
    expect(error).toBeInstanceOf(LeanApiContractError);
  });
});

describe('apiSend', () => {
  beforeEach(() => {
    setCsrfCookie(crypto.randomUUID());
  });

  afterEach(() => {
    clearCsrfCookie();
  });

  it('sends a JSON body and no idempotency header', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await expect(
      apiSend('POST', '/auth/sign-out', { reason: 'test' }, HealthResponse),
    ).resolves.toEqual({ status: 'ok' });

    const request = requestOf(fetchMock);
    expect(pathOf(request)).toBe('/api/v1/auth/sign-out');
    expect(request.method).toBe('POST');
    expect(request.credentials).toBe('same-origin');
    await expect(request.text()).resolves.toBe('{"reason":"test"}');
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(request.headers.has('idempotency-key')).toBe(false);
    expect(request.headers.get('accept')).toBe('application/json');
  });

  it('sends a PATCH with its JSON body', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await apiSend('PATCH', '/members/m-1', { role: 'tier2' }, HealthResponse);

    const request = requestOf(fetchMock);
    expect(pathOf(request)).toBe('/api/v1/members/m-1');
    expect(request.method).toBe('PATCH');
    await expect(request.text()).resolves.toBe('{"role":"tier2"}');
    expect(request.headers.get('content-type')).toBe('application/json');
  });

  it('omits the body and content type when there is no body', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await apiSend('POST', '/auth/sign-out', undefined, HealthResponse);

    const request = requestOf(fetchMock);
    expect(request.body).toBeNull();
    expect(request.headers.has('content-type')).toBe(false);
    expect(request.headers.has('idempotency-key')).toBe(false);
  });
});

describe('CSRF token', () => {
  const NOT_VERIFIED = {
    error: {
      code: 'forbidden',
      message: 'The request could not be verified. Reload the page and try again.',
      requestId: 'req_csrf',
    },
  };
  const ok = () => jsonResponse(200, { status: 'ok' });
  const pathsOf = (fetchMock: FetchMock) =>
    fetchMock.mock.calls.map(([request]) => `${request.method} ${new URL(request.url).pathname}`);

  afterEach(() => {
    clearCsrfCookie();
  });

  it('reads the cookie when each mutation is sent, so a sign-in in another tab is seen', async () => {
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    const fetchMock = stubFetchEach(ok);

    setCsrfCookie(first);
    await apiSend('POST', '/runs/r1/cancel', undefined, HealthResponse);
    setCsrfCookie(second);
    await apiSend('PATCH', '/members/m1', { role: 'tier2' }, HealthResponse);

    const sent = fetchMock.mock.calls.map(([request]) => request.headers.get('x-csrf-token'));
    expect(sent).toEqual([first, second]);
  });

  it('sends the header with mutations to its own /api only, never with a read', async () => {
    setCsrfCookie(crypto.randomUUID());
    const fetchMock = stubFetchEach(ok);

    await apiGet('/healthz', HealthResponse);
    await apiFetch('/healthz', parseHealth, { method: 'HEAD' });
    await apiSend('POST', '/runs/r1/cancel', undefined, HealthResponse);

    expect(fetchMock.mock.calls.map(([request]) => request.headers.has('x-csrf-token'))).toEqual([
      false,
      false,
      true,
    ]);
    for (const [request] of fetchMock.mock.calls) {
      expect(new URL(request.url).origin).toBe(globalThis.location.origin);
      expect(new URL(request.url).pathname.startsWith('/api/v1/')).toBe(true);
    }
  });

  it('asks GET /me once when the cookie is missing, then sends with the token it issued', async () => {
    const issued = crypto.randomUUID();
    const fetchMock = stubFetchEach((request) => {
      if (new URL(request.url).pathname === '/api/v1/me') setCsrfCookie(issued);
      return ok();
    });

    await Promise.all([
      apiSend('POST', '/runs/r1/cancel', undefined, HealthResponse),
      apiSend('POST', '/runs/r2/cancel', undefined, HealthResponse),
    ]);

    const [first, ...rest] = pathsOf(fetchMock);
    expect(first).toBe('GET /api/v1/me');
    expect(rest.toSorted()).toEqual(['POST /api/v1/runs/r1/cancel', 'POST /api/v1/runs/r2/cancel']);
    const posted = fetchMock.mock.calls.filter(([request]) => request.method === 'POST');
    expect(posted.map(([request]) => request.headers.get('x-csrf-token'))).toEqual([
      issued,
      issued,
    ]);
  });

  it('sends without a header when GET /me issues none, and asks no more', async () => {
    const fetchMock = stubFetchEach((request) =>
      new URL(request.url).pathname === '/api/v1/me' ? jsonResponse(401, {}) : ok(),
    );

    await apiSend('POST', '/runs/r1/cancel', undefined, HealthResponse);

    expect(pathsOf(fetchMock)).toEqual(['GET /api/v1/me', 'POST /api/v1/runs/r1/cancel']);
    expect(sentWith(fetchMock, 'POST').headers.has('x-csrf-token')).toBe(false);
  });

  it('signs in without asking for a token', async () => {
    const fetchMock = stubFetchEach(ok);

    await apiSend('POST', '/auth/sign-in/email', { email: 'a@b.example' }, HealthResponse);

    expect(pathsOf(fetchMock)).toEqual(['POST /api/v1/auth/sign-in/email']);
    expect(sentWith(fetchMock, 'POST').headers.has('x-csrf-token')).toBe(false);
  });

  it('never sends a refused mutation again, and names the refusal', async () => {
    setCsrfCookie(crypto.randomUUID());
    const fetchMock = stubFetchEach(() => jsonResponse(403, NOT_VERIFIED));

    const error = await apiSend('POST', '/runs/r1/cancel', undefined, HealthResponse).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(ApiError);
    expect(isRequestNotVerified(error)).toBe(true);
    expect(pathsOf(fetchMock)).toEqual(['POST /api/v1/runs/r1/cancel']);
  });

  it('tells a refused token from every other 403', () => {
    expect(isRequestNotVerified(new ApiError(403, NOT_VERIFIED))).toBe(true);
    const denied = { error: { ...NOT_VERIFIED.error, code: 'action_denied' } };
    const role = { error: { ...NOT_VERIFIED.error, message: 'Not allowed for your role' } };
    expect(isRequestNotVerified(new ApiError(403, denied))).toBe(false);
    expect(isRequestNotVerified(new ApiError(403, role))).toBe(false);
    expect(isRequestNotVerified(new ApiError(401, NOT_VERIFIED))).toBe(false);
    expect(isRequestNotVerified(new TypeError('Failed to fetch'))).toBe(false);
  });
});
