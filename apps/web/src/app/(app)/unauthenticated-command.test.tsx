import {
  newId,
  type ApprovalItem,
  type Case,
  type Member,
  type MeResponse,
  type Role,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SignedInApprovalQueue } from '@/features/approvals';
import { SessionBoundary } from '@/features/auth';
import { MemberSettings } from '@/features/settings';

const leavePage = vi.hoisted(() => vi.fn());
vi.mock('@/features/auth/utils/leave-page', () => ({ leavePage }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));

const SUMMARY = 'Refund 57.00 USD on order ORD-91C0D4';
const MEMBER_EMAIL = 'avery@harbor.example';

const organizationId = globalThis.crypto.randomUUID();
const userId = globalThis.crypto.randomUUID();
const caseId: Case['id'] = newId('case');

const approvalItem: ApprovalItem = {
  caseId,
  caseRef: 'HG-1002',
  action: {
    id: newId('actionRecord'),
    sessionId: newId('session'),
    elementId: 'refund',
    actionId: 'issueRefund',
    args: { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' },
    status: 'pending_approval',
    summary: SUMMARY,
    requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' },
    createdAt: '2026-12-14T09:30:00.000Z',
    executedAt: null,
    denialReason: null,
    decisionReason: null,
    approval: {
      id: newId('approval'),
      requiredRole: 'tier2',
      status: 'pending',
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      decidedBy: null,
      decidedAt: null,
      reason: null,
    },
  },
};

function createMember(memberUserId: string, name: string, email: string, role: Role): Member {
  return { id: globalThis.crypto.randomUUID(), userId: memberUserId, name, email, role };
}

const members = [
  createMember(userId, 'Dana Admin', 'dana@harbor.example', 'admin'),
  createMember(globalThis.crypto.randomUUID(), 'Avery Tier1', MEMBER_EMAIL, 'tier1'),
];

function createMe(role: Role): MeResponse {
  return {
    principal: { userId, organizationId, role },
    organization: { id: organizationId, name: 'Harbor Goods', slug: 'harbor' },
    name: 'Dana Admin',
  };
}

function refuse(status: number, code: string): Response {
  return Response.json(
    { error: { code, message: 'Refused', requestId: 'r' } },
    { status, headers: { 'content-type': 'application/json' } },
  );
}

const sessionIsOver = () => refuse(401, 'unauthenticated');

const server = {
  role: 'manager' as Role,
  readAgain: null as (() => Promise<Response>) | null,
};

function answer(request: Request): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method !== 'GET') return Promise.resolve(sessionIsOver());
  if (pathname === '/api/v1/me') return Promise.resolve(Response.json(createMe(server.role)));
  if (pathname === '/api/v1/policies') return Promise.resolve(Response.json({ items: [] }));
  if (server.readAgain !== null) return server.readAgain();
  if (pathname === '/api/v1/members') return Promise.resolve(Response.json({ members }));
  return Promise.resolve(Response.json({ items: [approvalItem], nextCursor: null }));
}

function holdAnswer() {
  const { promise, resolve } = Promise.withResolvers<Response>();
  return { promise, resolve };
}

function show(page: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <SessionBoundary>{page}</SessionBoundary>
    </QueryClientProvider>,
  );
  return client;
}

const user = userEvent.setup();

async function approveRequest() {
  await user.click(await screen.findByRole('button', { name: `Approve refund: ${SUMMARY}` }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Approve refund' }));
}

async function changeRole() {
  await user.selectOptions(await screen.findByLabelText('New role for Avery Tier1'), 'Manager');
  await user.click(screen.getByRole('button', { name: 'Change role: Avery Tier1' }));
  const dialog = within(screen.getByRole('dialog'));
  await user.click(dialog.getByRole('button', { name: 'Change role' }));
}

describe('a 401 to a command that turns it into an outcome', () => {
  beforeEach(() => {
    leavePage.mockClear();
    server.readAgain = null;
    document.cookie = `caselens-csrf=${globalThis.crypto.randomUUID()}`;
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'caselens-csrf=; max-age=0';
  });

  it.each([
    {
      command: 'an approval decision',
      role: 'manager' as const,
      page: <SignedInApprovalQueue />,
      send: approveRequest,
      result: 'Decision result',
      privateText: () => screen.queryAllByText(SUMMARY),
    },
    {
      command: 'a role change',
      role: 'admin' as const,
      page: <MemberSettings />,
      send: changeRole,
      result: 'Role change result',
      privateText: () => screen.queryAllByText(MEMBER_EMAIL),
    },
  ])(
    'leaves private data on the page until a later read answers 401 too: $command',
    async ({ role, page, send, result, privateText }) => {
      server.role = role;
      const client = show(page);
      await waitFor(() => {
        expect(privateText()).not.toHaveLength(0);
      });

      const heldRead = holdAnswer();
      server.readAgain = () => heldRead.promise;
      await send();
      await waitFor(() => {
        expect(screen.getByRole('status', { name: result })).toHaveTextContent(
          'you are signed out',
        );
      });
      expect(privateText()).not.toHaveLength(0);
      expect(leavePage).not.toHaveBeenCalled();

      await act(async () => {
        heldRead.resolve(refuse(503, 'service_unavailable'));
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      expect(privateText()).not.toHaveLength(0);
      expect(client.getQueryCache().getAll()).not.toEqual([]);
      expect(leavePage).not.toHaveBeenCalled();

      server.readAgain = () => Promise.resolve(sessionIsOver());
      await act(() => client.invalidateQueries());
      expect(leavePage).toHaveBeenCalledExactlyOnceWith('ended');
      expect(privateText()).toHaveLength(0);
      expect(client.getQueryCache().getAll()).toEqual([]);
    },
  );
});
