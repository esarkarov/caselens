import { newId, type ActionRecord, type ApprovalItem } from '@caselens/contracts';

type Approval = NonNullable<ActionRecord['approval']>;

interface ApprovalRequestChanges extends Partial<Omit<ApprovalItem, 'action'>> {
  /** With `approval: null` the request has no approval. */
  readonly action?: Partial<ActionRecord>;
  readonly approval?: Partial<Approval>;
}

/** A valid refund of 57.00 USD that waits for a tier 2 agent, with the given changes. */
export function createApprovalRequest({
  action,
  approval,
  ...request
}: ApprovalRequestChanges = {}): ApprovalItem {
  return {
    caseId: newId('case'),
    caseRef: 'HG-1002',
    ...request,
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
