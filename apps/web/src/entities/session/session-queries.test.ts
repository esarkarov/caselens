import { newId } from '@caselens/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiContractError, ApiError } from '@/shared/api-client';

import { readLogPage, sessionActionsQuery, sessionKeys, sessionQuery } from './session-queries';

const caseId = newId('case');
const sessionId = newId('session');

describe('the session reads', () => {
  it('keep the values of their keys', () => {
    const datasetId = newId('dataset');

    expect(sessionQuery(caseId).queryKey).toEqual(['workspace', 'session', caseId]);
    expect(sessionActionsQuery(sessionId).queryKey).toEqual(['workspace', 'actions', sessionId]);
    expect(sessionKeys.datasetPage(sessionId, datasetId, null, 10)).toEqual([
      'workspace',
      'dataset',
      sessionId,
      datasetId,
      null,
      10,
    ]);
  });

  it('never read the session of a case again, and leave the actions at the default', () => {
    expect(sessionQuery(caseId).staleTime).toBe(Infinity);
    expect(sessionActionsQuery(sessionId).staleTime).toBeUndefined();
  });
});

describe('readLogPage', () => {
  const entry = (seq: number) => ({
    seq,
    event: { type: 'run.started', payload: { runId: newId('run') } },
    createdAt: '2026-12-14T10:00:00.000Z',
  });

  function stubAnswer(status: number, body: unknown) {
    const fetchMock = vi.fn<(request: Request) => Promise<Response>>(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const read = (after: number) => readLogPage(sessionId, after, new AbortController().signal);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['the first page', 0, { entries: [entry(1), entry(2)], nextAfter: 2 }],
    ['a next page', 200, { entries: [entry(201)], nextAfter: 201 }],
    ['the last page', 400, { entries: [entry(401)], nextAfter: null }],
  ])('reads %s and keeps its order and cursor', async (_page, after, answer) => {
    const fetchMock = stubAnswer(200, answer);

    await expect(read(after)).resolves.toEqual(answer);

    expect(fetchMock).toHaveBeenCalledOnce();
    const url = new URL(fetchMock.mock.calls[0]?.[0].url ?? '');
    expect(`${url.pathname}${url.search}`).toBe(
      `/api/v1/sessions/${sessionId}/log?after=${String(after)}&limit=200`,
    );
  });

  it('passes on what the server refused', async () => {
    stubAnswer(404, { error: { code: 'not_found', message: 'Not found', requestId: 'r-1' } });

    const error = await read(0).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404 });
  });

  it('refuses an answer that is not a page of the log', async () => {
    stubAnswer(200, { entries: [] });

    await expect(read(0)).rejects.toBeInstanceOf(ApiContractError);
  });

  it('ends with the reason of an aborted request', async () => {
    const fetchMock = vi.fn(
      (request: Request) =>
        new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener('abort', () => {
            reject(request.signal.reason as Error);
          });
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const failure = readLogPage(sessionId, 0, controller.signal).catch((e: unknown) => e);
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledOnce();
    });
    controller.abort();

    expect(await failure).toBe(controller.signal.reason);
  });
});
