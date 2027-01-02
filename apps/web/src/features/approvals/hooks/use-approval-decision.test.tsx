import type { Case, SessionActionsResponse } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { caseQuery } from '@/entities/case';
import { sessionActionsQuery } from '@/entities/session';
import { ApiError } from '@/shared/api-client';

import { mapApprovalItemToRequest } from '../mappers/approval-request-mapper';
import { createApprovalItem } from '../testing/approval-request';
import { useApprovalDecision } from './use-approval-decision';
import { approvalKeys } from './use-approvals-query';

const item = createApprovalItem({ approval: { expiresAt: '2026-12-15T09:30:00.000Z' } });
const approvalRequest = mapApprovalItemToRequest(item);

function renderDecision(client = new QueryClient()) {
  return renderHook(() => useApprovalDecision(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}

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
    const { result } = renderDecision();

    const { decide } = result.current;
    act(() => {
      void decide(approvalRequest, { decision: 'approve' });
      void decide(approvalRequest, { decision: 'reject', reason: 'No photo' });
    });

    await waitFor(() => {
      expect(result.current.notice?.outcome).toEqual({ kind: 'executed' });
      expect(result.current.decisionInFlight).toBeNull();
    });
    expect(bodies).toEqual([{ decision: 'approve' }]);
  });

  it('leaves no typed reason in the mutation cache after a decision', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(Response.json({ action: { ...item.action, status: 'rejected' } })),
      ),
    );
    const client = new QueryClient();
    const { result } = renderDecision(client);

    await act(() => result.current.decide(approvalRequest, { decision: 'reject', reason: 'Old' }));

    await waitFor(() => {
      expect(client.getMutationCache().getAll()).toEqual([]);
    });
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
      async (decision, status, typedReason) => {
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
        const readAgain = vi.spyOn(client, 'invalidateQueries');
        const { result } = renderDecision(client);

        await act(async () => {
          await expect(result.current.decide(approvalRequest, decision)).rejects.toBe(broken);
        });

        expect(result.current.notice).toEqual({
          id: 2,
          outcome: { kind: 'unexpected' },
          approvalRequest,
          typedReason,
        });
        expect(result.current.decisionInFlight).toBeNull();
        expect(result.current.answeredRequestIds.size).toBe(0);
        expect(readAgain).toHaveBeenCalledExactlyOnceWith({ queryKey: approvalKeys.all() });

        await act(() => result.current.decide(approvalRequest, decision));

        expect(send).toHaveBeenCalledTimes(2);
        expect(result.current.notice?.outcome).toEqual({ kind: status });
      },
    );
  });

  describe('after a 409', () => {
    const ACTIONS = `/sessions/${item.action.sessionId}/actions`;
    const CASE = `/cases/${item.caseId}`;

    const openCase: Case = {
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
    const pendingActions: SessionActionsResponse = {
      surfaceRev: null,
      offers: [],
      actions: [item.action],
    };

    function renderConflict(client?: QueryClient) {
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
      const { result } = renderDecision(client);

      function answer(path: string, body: unknown) {
        waiting.get(path)?.(Response.json(body));
      }

      function approve() {
        act(() => {
          void result.current.decide(approvalRequest, { decision: 'approve' });
        });
      }

      return { result, reads, answer, approve };
    }

    afterEach(() => {
      vi.useRealTimers();
    });

    it('reads the actions and the case once each, at the same time and past the cache', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-14T10:00:00.000Z') });
      const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
      client.setQueryData(sessionActionsQuery(item.action.sessionId).queryKey, pendingActions);
      client.setQueryData(caseQuery(item.caseId).queryKey, openCase);
      const { result, reads, answer, approve } = renderConflict(client);

      approve();

      await waitFor(() => {
        expect(reads).toHaveLength(2);
      });
      expect(new Set(reads)).toEqual(new Set([ACTIONS, CASE]));
      expect(result.current.notice?.outcome).toEqual({ kind: 'sending' });

      answer(ACTIONS, pendingActions);
      answer(CASE, { ...openCase, status: 'closed' });
      await waitFor(() => {
        expect(result.current.notice?.outcome).toEqual({ kind: 'closed' });
        expect(result.current.decisionInFlight).toBeNull();
      });
      expect(reads).toHaveLength(2);
    });

    it('calls a request expired by the time after both answers', async () => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-15T09:29:59.000Z') });
      const { result, reads, answer, approve } = renderConflict();

      approve();
      await waitFor(() => {
        expect(reads).toHaveLength(2);
      });
      answer(ACTIONS, pendingActions);
      vi.setSystemTime(new Date('2026-12-15T09:30:01.000Z'));
      answer(CASE, openCase);

      await waitFor(() => {
        expect(result.current.notice?.outcome).toEqual({ kind: 'expired' });
      });
    });
  });
});
