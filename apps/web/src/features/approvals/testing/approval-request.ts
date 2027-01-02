import { newId, type ActionRecord, type ApprovalItem } from '@caselens/contracts';

import { mapApprovalItemToRequest } from '../mappers/approval-request-mapper';
import type { ApprovalRequest } from '../models/approval-request';

export type ApprovalRecord = NonNullable<ActionRecord['approval']>;

export type ApprovalItemChanges = Readonly<
  Partial<Omit<ApprovalItem, 'action'>> & {
    action?: Partial<ActionRecord>;
    approval?: Partial<ApprovalRecord>;
  }
>;

export function createApprovalItem({
  action,
  approval,
  ...item
}: ApprovalItemChanges = {}): ApprovalItem {
  return {
    caseId: newId('case'),
    caseRef: 'HG-1002',
    ...item,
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
        id: newId('approval'),
        requiredRole: 'tier2',
        status: 'pending',
        expiresAt: '2026-12-15T09:30:00.000Z',
        decidedBy: null,
        decidedAt: null,
        reason: null,
        ...approval,
      },
      ...action,
    },
  };
}

export function createApprovalRequest(changes?: ApprovalItemChanges): ApprovalRequest {
  return mapApprovalItemToRequest(createApprovalItem(changes));
}
