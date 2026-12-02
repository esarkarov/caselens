import { newId, type Interaction } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionId } from './fake-event-source';
import { useRendererHost } from './use-renderer-host';

const datasetId = newId('dataset');
const versions = [newId('policyVersion'), newId('policyVersion')] as const;
const clauseId = newId('policyClause');
const requested: string[] = [];

const version = (id: string, status: 'active' | 'retired') => ({
  id,
  version: status === 'active' ? 2 : 1,
  status,
  limits: { refundApprovalLimitMinor: { tier1: 1, tier2: 2, manager: 3, admin: 0 } },
  createdAt: '2026-12-01T00:00:00.000Z',
});

const clause = { id: clauseId, clauseKey: 'LD-1', title: 'Late', text: 'Refund.', appliesTo: [] };

function bodyFor(path: string): unknown {
  if (path.endsWith('/policies')) {
    return { items: [version(versions[0], 'retired'), version(versions[1], 'active')] };
  }
  if (path.endsWith(versions[0])) return { ...version(versions[0], 'retired'), clauses: [clause] };
  if (path.endsWith(versions[1])) return { ...version(versions[1], 'active'), clauses: [] };
  return { datasetId, columns: [], rowCount: 0, items: [], nextCursor: null };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useRendererHost(sessionId), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

const interaction = (route: Interaction['route']): Interaction => ({
  surfaceId: 'case-view',
  rev: 0,
  elementId: 'x',
  event: 'submit',
  route,
  payload: {},
  clientEventId: '8d0c3f4e-9a7e-4f59-9b0e-5d3a1c2b4e6f',
});

describe('useRendererHost', () => {
  beforeEach(() => {
    requested.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        const url = new URL(request.url);
        requested.push(`${url.pathname}${url.search}`);
        return Promise.resolve(
          new Response(JSON.stringify(bodyFor(url.pathname)), {
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pages datasets of this session', async () => {
    const { result } = setup();

    await result.current.host.loadDatasetPage(datasetId, null, 10);
    await result.current.host.loadDatasetPage(datasetId, 'c+/=', 10);

    const base = `/api/v1/sessions/${sessionId}/datasets/${datasetId}`;
    expect(requested).toEqual([`${base}?limit=10`, `${base}?limit=10&cursor=c%2B%2F%3D`]);
  });

  it('finds a cited clause, looking at the active version first', async () => {
    const { result } = setup();

    await expect(result.current.host.resolvePolicyClause(clauseId)).resolves.toEqual(clause);
    await expect(
      result.current.host.resolvePolicyClause(newId('policyClause')),
    ).resolves.toBeNull();

    expect(requested.slice(0, 3)).toEqual([
      '/api/v1/policies',
      `/api/v1/policies/${versions[1]}`,
      `/api/v1/policies/${versions[0]}`,
    ]);
  });

  it('says that agent and action events are not available yet, and offers no effect summary', async () => {
    const { result } = setup();

    act(() => {
      result.current.host.dispatch(interaction('data'));
    });
    expect(result.current.notice).toBeNull();
    act(() => {
      result.current.host.dispatch(interaction('agent'));
    });

    expect(result.current.notice).toBe('This action is not available yet.');
    await expect(
      result.current.host.describeAction({ actionId: 'addNote', args: {} }),
    ).resolves.toBeNull();
    expect(requested).toEqual([]);
  });
});
