import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError, apiFetch } from './index';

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
