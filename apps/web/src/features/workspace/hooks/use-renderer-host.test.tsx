import { newId, type Interaction } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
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

const commands = {
  dispatch: vi.fn<(interaction: Interaction) => void>(),
  describeAction: vi.fn(() => Promise.resolve('Refund 57.00 EUR on order 1002')),
};

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useRendererHost(sessionId, commands), {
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
  clientEventId: globalThis.crypto.randomUUID(),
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

    await result.current.loadDatasetPage(datasetId, null, 10);
    await result.current.loadDatasetPage(datasetId, 'c+/=', 10);

    const base = `/api/v1/sessions/${sessionId}/datasets/${datasetId}`;
    expect(requested).toEqual([`${base}?limit=10`, `${base}?limit=10&cursor=c%2B%2F%3D`]);
  });

  it('finds a cited clause, looking at the active version first', async () => {
    const { result } = setup();

    await expect(result.current.resolvePolicyClause(clauseId)).resolves.toEqual(clause);
    await expect(result.current.resolvePolicyClause(newId('policyClause'))).resolves.toBeNull();

    expect(requested.slice(0, 3)).toEqual([
      '/api/v1/policies',
      `/api/v1/policies/${versions[1]}`,
      `/api/v1/policies/${versions[0]}`,
    ]);
  });

  it('keeps the data loaders when only the commands are new, so the view loads nothing again', () => {
    const client = new QueryClient();
    const { result, rerender } = renderHook((props) => useRendererHost(sessionId, props), {
      initialProps: commands,
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });
    const before = result.current;

    rerender({ ...commands, describeAction: vi.fn(() => Promise.resolve('Another text')) });

    expect(result.current.describeAction).not.toBe(before.describeAction);
    expect(result.current.loadDatasetPage).toBe(before.loadDatasetPage);
    expect(result.current.resolvePolicyClause).toBe(before.resolvePolicyClause);
  });

  it('hands interactions and effect summaries to the workspace commands', async () => {
    const { result } = setup();
    const sent = interaction('agent');

    result.current.dispatch(sent);
    const summary = await result.current.describeAction({ actionId: 'addNote', args: {} });

    expect(commands.dispatch).toHaveBeenCalledWith(sent);
    expect(summary).toBe('Refund 57.00 EUR on order 1002');
    expect(commands.describeAction).toHaveBeenCalledWith({ actionId: 'addNote', args: {} });
    expect(requested).toEqual([]);
  });
});
