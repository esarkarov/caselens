import { HealthResponse } from '@caselens/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiContractError, ApiError, apiFetch, apiGet, apiSend } from './index';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const parseHealth = (body: unknown) => {
  if (typeof body === 'object' && body !== null && 'status' in body && body.status === 'ok') {
    return { status: 'ok' as const };
  }
  throw new Error('unexpected body');
};

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls the same-origin /api/v1 path and parses the body', async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonResponse(200, { status: 'ok' })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiFetch('/healthz', parseHealth)).resolves.toEqual({ status: 'ok' });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/healthz');
    expect(init.credentials).toBe('same-origin');
    expect(new Headers(init.headers).get('accept')).toBe('application/json');
  });

  it('throws ApiError carrying status and body on non-2xx responses', async () => {
    const envelope = { error: { code: 'not_found', message: 'missing', requestId: 'r1' } };
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(jsonResponse(404, envelope))),
    );

    const failure = apiFetch('/missing', parseHealth);

    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(failure).rejects.toMatchObject({ status: 404, body: envelope });
  });
});

function stubFetch(response: Response) {
  const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
    Promise.resolve(response),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function requestOf(fetchMock: ReturnType<typeof stubFetch>): [string, RequestInit] {
  const call = fetchMock.mock.calls[0];
  if (call === undefined) {
    throw new Error('fetch was not called');
  }
  return call;
}

describe('apiGet', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses a successful response with the given schema', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await expect(apiGet('/healthz', HealthResponse)).resolves.toEqual({ status: 'ok' });

    const [url, init] = requestOf(fetchMock);
    expect(url).toBe('/api/v1/healthz');
    expect(init.method).toBe('GET');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has('content-type')).toBe(false);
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
});

describe('apiSend', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends a JSON body with the idempotency key', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await expect(
      apiSend('POST', '/auth/sign-out', { reason: 'test' }, HealthResponse, 'idem_123'),
    ).resolves.toEqual({ status: 'ok' });

    const [url, init] = requestOf(fetchMock);
    const headers = new Headers(init.headers);
    expect(url).toBe('/api/v1/auth/sign-out');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBe('{"reason":"test"}');
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('idempotency-key')).toBe('idem_123');
    expect(headers.get('accept')).toBe('application/json');
  });

  it('omits the body and content type when there is no body', async () => {
    const fetchMock = stubFetch(jsonResponse(200, { status: 'ok' }));

    await apiSend('POST', '/auth/sign-out', undefined, HealthResponse);

    const [, init] = requestOf(fetchMock);
    const headers = new Headers(init.headers);
    expect(init.body).toBeUndefined();
    expect(headers.has('content-type')).toBe(false);
    expect(headers.has('idempotency-key')).toBe(false);
  });
});
