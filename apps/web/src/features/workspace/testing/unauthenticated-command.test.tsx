import type { MeResponse, SessionActionsResponse, Surface } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionBoundary } from '@/features/auth';

import { Investigation } from '../ui/investigation';
import { caseRecord, FakeEventSource, sessionId, snapshot } from './fake-event-source';

const leavePage = vi.hoisted(() => vi.fn());
vi.mock('@/features/auth/utils/leave-page', () => ({ leavePage }));

const SUMMARY = 'Refund 57.00 EUR on order HG-1002';
const RATIONALE = 'The parcel arrived nine days late.';
const REFUND = {
  actionId: 'issueRefund',
  args: { orderId: 'HG-1002', amountMinor: 5700, currency: 'EUR' },
} as const;

const surface: Surface = {
  schemaVersion: 1,
  catalogVersion: '2026.12',
  surfaceId: 'case-view',
  rev: 1,
  root: 'refund',
  elements: {
    refund: {
      id: 'refund',
      type: 'ApprovalCard',
      v: 1,
      props: { title: 'Refund the order', rationale: RATIONALE, action: REFUND },
    },
  },
  state: {},
};

const sessionActions: SessionActionsResponse = {
  surfaceRev: 1,
  offers: [{ elementId: 'refund', ...REFUND, summary: SUMMARY, requiredRole: null, blocked: null }],
  actions: [],
};

const organizationId = globalThis.crypto.randomUUID();
const me: MeResponse = {
  principal: { userId: globalThis.crypto.randomUUID(), organizationId, role: 'tier2' },
  organization: { id: organizationId, name: 'Harbor Goods', slug: 'harbor' },
  name: 'Tess Tier',
};
const firstSnapshot = snapshot(1, null, { surface });

function refuse(status: number, code: string): Response {
  return Response.json({ error: { code, message: 'Refused', requestId: 'r' } }, { status });
}

const server = { readAgain: null as (() => Promise<Response>) | null };

function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === 'POST') return Promise.resolve(refuse(401, 'unauthenticated'));
  if (pathname === '/api/v1/me') return Promise.resolve(Response.json(me));
  if (server.readAgain !== null) return server.readAgain();
  return Promise.resolve(
    Response.json(pathname.endsWith('/actions') ? sessionActions : firstSnapshot),
  );
}

describe('a 401 to an action of a case', () => {
  beforeEach(() => {
    leavePage.mockClear();
    server.readAgain = null;
    FakeEventSource.instances = [];
    document.cookie = `caselens-csrf=${globalThis.crypto.randomUUID()}`;
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'caselens-csrf=; max-age=0';
  });

  it('leaves the case on the page until a later read answers 401 too', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SessionBoundary>
          <Investigation sessionId={sessionId} snapshot={firstSnapshot} caseRecord={caseRecord} />
        </SessionBoundary>
      </QueryClientProvider>,
    );
    const approve = await screen.findByRole('button', { name: `Approve ${SUMMARY}` });

    server.readAgain = () => Promise.resolve(refuse(503, 'service_unavailable'));
    await user.click(approve);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'Action result' })).toHaveTextContent(
        'Not done: you are signed out.',
      );
    });
    expect(screen.queryAllByText(RATIONALE)).not.toHaveLength(0);
    expect(leavePage).not.toHaveBeenCalled();

    server.readAgain = () => Promise.resolve(refuse(401, 'unauthenticated'));
    await act(() => client.invalidateQueries());
    expect(leavePage).toHaveBeenCalledExactlyOnceWith('ended');
    expect(screen.queryAllByText(RATIONALE)).toHaveLength(0);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(FakeEventSource.instances.every(({ readyState }) => readyState === 2)).toBe(true);
  });
});
