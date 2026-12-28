import { newId, type ApprovalItem } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useApprovalDecision } from './use-approval-decision';

const approvalId = newId('approval');

const item: ApprovalItem = {
  caseId: newId('case'),
  caseRef: 'HG-1002',
  action: {
    id: newId('actionRecord'),
    sessionId: newId('session'),
    elementId: 'refund',
    actionId: 'issueRefund',
    args: { orderId: 'ORD-91C0D4', amountMinor: 5700, currency: 'USD' },
    status: 'pending_approval',
    summary: 'Refund 57.00 USD on order ORD-91C0D4',
    requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Avery Tier1' },
    createdAt: '2026-12-14T09:30:00.000Z',
    executedAt: null,
    denialReason: null,
    decisionReason: null,
    approval: {
      id: approvalId,
      requiredRole: 'tier2',
      status: 'pending',
      expiresAt: '2026-12-15T09:30:00.000Z',
      decidedBy: null,
      decidedAt: null,
      reason: null,
    },
  },
};

describe('useApprovalDecision', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends one request for two decisions made before React draws again', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        bodies.push(await input.json());
        return Response.json({ action: { ...item.action, status: 'executed' } });
      }),
    );
    const client = new QueryClient();
    const { result } = renderHook(() => useApprovalDecision(), {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    });

    const { decide } = result.current;
    act(() => {
      void decide(item, approvalId, { decision: 'approve' });
      void decide(item, approvalId, { decision: 'reject', reason: 'No photo' });
    });

    await waitFor(() => {
      expect(result.current.notice?.outcome).toEqual({ kind: 'executed' });
      expect(result.current.sending).toBeNull();
    });
    expect(bodies).toEqual([{ decision: 'approve' }]);
  });
});
