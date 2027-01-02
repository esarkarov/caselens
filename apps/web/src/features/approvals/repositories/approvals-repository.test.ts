import type { Case, SessionActionsResponse } from '@caselens/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/shared/api-client';

import { approvalsApi } from '../api/approvals-api';
import { mapApprovalItemToRequest } from '../mappers/approval-request-mapper';
import type { DecisionOutcome } from '../models/decision';
import {
  createApprovalItem,
  createApprovalRequest,
  type ApprovalRecord,
} from '../testing/approval-request';
import { approvalsRepository } from './approvals-repository';

const BEFORE_EXPIRY = new Date('2026-12-15T09:29:59.000Z');
const AFTER_EXPIRY = new Date('2026-12-15T09:30:01.000Z');

const item = createApprovalItem({ approval: { expiresAt: '2026-12-15T09:30:00.000Z' } });
const approvalRequest = mapApprovalItemToRequest(item);
const approvalId = approvalRequest.approval?.id;

function createCase(status: Case['status'] = 'open'): Case {
  return {
    id: item.caseId,
    externalRef: item.caseRef,
    type: 'damaged_item',
    status,
    assigneeUserId: null,
    orderRef: null,
    customerRef: 'CUS-1',
    subject: 'A broken lamp',
    createdAt: '2026-12-14T09:00:00.000Z',
    updatedAt: '2026-12-14T09:00:00.000Z',
  };
}

function createSessionActions(changes: Partial<ApprovalRecord> = {}): SessionActionsResponse {
  const { action } = item;
  const approval = action.approval && { ...action.approval, ...changes };
  return { surfaceRev: null, offers: [], actions: [{ ...action, approval }] };
}

function createApiError(status: number, code: string, message: string) {
  return new ApiError(status, { error: { code, message, requestId: 'r' } });
}

const CONFLICT = createApiError(409, 'conflict', 'Conflict');
const SELF_APPROVAL = createApiError(403, 'action_denied', 'The action was denied: self_approval');

describe('approvalsRepository.submitDecision', () => {
  const calls: unknown[][] = [];
  const server: {
    submitDecision: () => ReturnType<typeof approvalsApi.submitDecision>;
    getSessionActions: () => ReturnType<typeof approvalsApi.getSessionActions>;
    getCase: () => ReturnType<typeof approvalsApi.getCase>;
  } = {
    submitDecision: () => Promise.reject(CONFLICT),
    getSessionActions: () => Promise.resolve(createSessionActions()),
    getCase: () => Promise.resolve(createCase()),
  };

  function approve() {
    return approvalsRepository.submitDecision(approvalRequest, { decision: 'approve' });
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: BEFORE_EXPIRY });
    calls.length = 0;
    server.submitDecision = () => Promise.reject(CONFLICT);
    server.getSessionActions = () => Promise.resolve(createSessionActions());
    server.getCase = () => Promise.resolve(createCase());
    vi.spyOn(approvalsApi, 'submitDecision').mockImplementation((...sent) => {
      calls.push(['submitDecision', ...sent]);
      return server.submitDecision();
    });
    vi.spyOn(approvalsApi, 'getSessionActions').mockImplementation((...sent) => {
      calls.push(['getSessionActions', ...sent]);
      return server.getSessionActions();
    });
    vi.spyOn(approvalsApi, 'getCase').mockImplementation((...sent) => {
      calls.push(['getCase', ...sent]);
      return server.getCase();
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(['executed', 'executing', 'failed', 'rejected', 'expired'] as const)(
    'says what the record says: %s',
    async (status) => {
      server.submitDecision = () => Promise.resolve({ action: { ...item.action, status } });

      await expect(approve()).resolves.toEqual({ kind: status });
      expect(calls).toEqual([['submitDecision', approvalId, { decision: 'approve' }]]);
    },
  );

  it('returns a refusal without a read', async () => {
    server.submitDecision = () => Promise.reject(SELF_APPROVAL);

    await expect(approve()).resolves.toEqual({ kind: 'self_approval' });
    expect(calls).toEqual([['submitDecision', approvalId, { decision: 'approve' }]]);
  });

  it('sends nothing for a request without an approval', async () => {
    const withoutApproval = createApprovalRequest({ action: { approval: null } });

    await expect(
      approvalsRepository.submitDecision(withoutApproval, { decision: 'approve' }),
    ).resolves.toEqual({ kind: 'not_decidable' });
    expect(calls).toEqual([]);
  });

  it('reads the actions and the case once after a conflict', async () => {
    await approve();

    expect(calls).toEqual([
      ['submitDecision', approvalId, { decision: 'approve' }],
      ['getSessionActions', item.action.sessionId],
      ['getCase', item.caseId],
    ]);
  });

  it.each<[string, Partial<typeof server>, DecisionOutcome]>([
    [
      'approved by someone else',
      {
        getSessionActions: () =>
          Promise.resolve(
            createSessionActions({
              status: 'approved',
              decidedBy: { userId: globalThis.crypto.randomUUID(), name: 'Casey Manager' },
            }),
          ),
      },
      { kind: 'already_decided', decision: 'approved', by: 'Casey Manager' },
    ],
    [
      'rejected by nobody it can name',
      { getSessionActions: () => Promise.resolve(createSessionActions({ status: 'rejected' })) },
      { kind: 'already_decided', decision: 'rejected', by: null },
    ],
    [
      'stored as expired',
      { getSessionActions: () => Promise.resolve(createSessionActions({ status: 'expired' })) },
      { kind: 'expired' },
    ],
    [
      'waiting on a closed case',
      { getCase: () => Promise.resolve(createCase('closed')) },
      { kind: 'closed' },
    ],
    ['waiting, for a reason it cannot see', {}, { kind: 'not_decidable' }],
    [
      'gone from the session',
      { getSessionActions: () => Promise.resolve({ ...createSessionActions(), actions: [] }) },
      { kind: 'not_decidable' },
    ],
  ])('explains a conflict for a request %s', async (_, answers, outcome) => {
    Object.assign(server, answers);
    await expect(approve()).resolves.toEqual(outcome);
  });

  it.each(['getSessionActions', 'getCase'] as const)(
    'never says approved when %s after a conflict fails',
    async (read) => {
      Object.assign(server, { [read]: () => Promise.reject(new TypeError('Failed to fetch')) });

      await expect(approve()).resolves.toEqual({ kind: 'not_decidable' });
    },
  );

  it('calls a request expired by the time after the reads', async () => {
    server.getCase = () => {
      vi.setSystemTime(AFTER_EXPIRY);
      return Promise.resolve(createCase());
    };

    await expect(approve()).resolves.toEqual({ kind: 'expired' });
  });
});
