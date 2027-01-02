import {
  newId,
  type ApprovalItem,
  type Case,
  type SessionActionsResponse,
} from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { caseQuery } from '@/entities/case';
import { sessionActionsQuery } from '@/entities/session';
import { ApiError } from '@/shared/api-client';

import { approvalKeys } from '../api/approvals';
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

  describe('after an unexpected error', () => {
    afterEach(() => {
      Reflect.deleteProperty(ApiError, Symbol.hasInstance);
      vi.restoreAllMocks();
    });

    it.each([
      [{ decision: 'approve' }, 'executed', null],
      [{ decision: 'reject', reason: 'No photo' }, 'rejected', 'No photo'],
    ] as const)(
      'to %o says that the result is not known, reads the queue again, and is free',
      async (request, status, typedReason) => {
        const broken = new Error('Broken');
        Object.defineProperty(ApiError, Symbol.hasInstance, {
          configurable: true,
          value: () => {
            throw broken;
          },
        });
        const answers = [
          new Response(null, { status: 418 }),
          Response.json({ action: { ...item.action, status } }),
        ];
        const send = vi.fn(() => Promise.resolve(answers.shift() ?? Response.error()));
        vi.stubGlobal('fetch', send);
        vi.spyOn(document, 'cookie', 'get').mockReturnValue('caselens-csrf=x');
        const client = new QueryClient();
        const reread = vi.spyOn(client, 'invalidateQueries');
        const { result } = renderHook(() => useApprovalDecision(), {
          wrapper: ({ children }) => (
            <QueryClientProvider client={client}>{children}</QueryClientProvider>
          ),
        });

        await act(async () => {
          await expect(result.current.decide(item, approvalId, request)).rejects.toBe(broken);
        });

        expect(result.current.notice).toEqual({
          id: 2,
          outcome: { kind: 'unexpected' },
          approvalRequest: item,
          typedReason,
        });
        expect(result.current.sending).toBeNull();
        expect(result.current.settled.size).toBe(0);
        expect(reread).toHaveBeenCalledExactlyOnceWith({ queryKey: approvalKeys.all() });

        await act(() => result.current.decide(item, approvalId, request));

        expect(send).toHaveBeenCalledTimes(2);
        expect(result.current.notice?.outcome).toEqual({ kind: status });
      },
    );
  });

  describe('after a 409', () => {
    const ACTIONS = `/sessions/${item.action.sessionId}/actions`;
    const CASE = `/cases/${item.caseId}`;

    const found: Case = {
      id: item.caseId,
      externalRef: item.caseRef,
      type: 'damaged_item',
      status: 'open',
      assigneeUserId: null,
      orderRef: null,
      customerRef: 'CUS-1',
      subject: 'A broken lamp',
      createdAt: '2026-12-14T09:00:00.000Z',
      updatedAt: '2026-12-14T09:00:00.000Z',
    };
    const pending: SessionActionsResponse = {
      surfaceRev: null,
      offers: [],
      actions: [item.action],
    };

    /** Refuses the decision with a 409 and holds both reads until `answer` is called. */
    function conflicting(client = new QueryClient()) {
      const reads: string[] = [];
      const waiting = new Map<string, (response: Response) => void>();
      vi.stubGlobal(
        'fetch',
        vi.fn((input: Request) => {
          const path = new URL(input.url).pathname.replace('/api/v1', '');
          if (path.endsWith('/decision')) {
            const error = { code: 'conflict', message: 'Conflict', requestId: 'r' };
            return Promise.resolve(Response.json({ error }, { status: 409 }));
          }
          if (path !== ACTIONS && path !== CASE) {
            return Promise.resolve(new Response(null, { status: 401 }));
          }
          reads.push(path);
          return new Promise<Response>((resolve) => {
            waiting.set(path, resolve);
          });
        }),
      );
      const { result } = renderHook(() => useApprovalDecision(), {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });
      const answer = (path: string, body: unknown) => {
        waiting.get(path)?.(Response.json(body));
      };
      const approve = () => {
        act(() => {
          void result.current.decide(item, approvalId, { decision: 'approve' });
        });
      };
      return { result, reads, answer, approve };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('reads the actions and the case once each, at the same time and past the cache', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T10:00:00.000Z') });
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
      client.setQueryData(sessionActionsQuery(item.action.sessionId).queryKey, pending);
      client.setQueryData(caseQuery(item.caseId).queryKey, found);
      const { result, reads, answer, approve } = conflicting(client);

      approve();

      await waitFor(() => {
        expect(reads).toHaveLength(2);
      });
      expect(new Set(reads)).toEqual(new Set([ACTIONS, CASE]));
      expect(result.current.notice?.outcome).toEqual({ kind: 'sending' });

      answer(ACTIONS, pending);
      answer(CASE, { ...found, status: 'closed' });
      await waitFor(() => {
        expect(result.current.notice?.outcome).toEqual({ kind: 'closed' });
        expect(result.current.sending).toBeNull();
      });
      expect(reads).toHaveLength(2);
    });

    it('calls a request expired by the time after both answers', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T09:29:59.000Z') });
      const { result, reads, answer, approve } = conflicting();

      approve();
      await waitFor(() => {
        expect(reads).toHaveLength(2);
      });
      answer(ACTIONS, pending);
      vi.setSystemTime(new Date('2026-12-15T09:30:01.000Z'));
      answer(CASE, found);

      await waitFor(() => {
        expect(result.current.notice?.outcome).toEqual({ kind: 'expired' });
      });
    });
  });
});
