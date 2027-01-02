import { newId, type ActionRecord, type ApprovalItem } from '@caselens/contracts';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ApprovalCard } from './approval-card';
import { DecisionPanel, type DecisionPanelProps } from './decision-panel';

type Approval = NonNullable<ActionRecord['approval']>;

const person = (name: string) => ({ userId: globalThis.crypto.randomUUID(), name });

function request(action: Partial<ActionRecord> = {}, approval: Partial<Approval> = {}) {
  return {
    caseId: newId('case'),
    caseRef: 'EX-CASE-1',
    action: {
      id: newId('actionRecord'),
      sessionId: newId('session'),
      elementId: 'refund',
      actionId: 'issueRefund',
      args: { orderId: 'EX-1001', amountMinor: 41_050, currency: 'USD' },
      status: 'pending_approval',
      summary: 'Refund 410.50 USD on order EX-1001',
      requestedBy: person('Example Agent'),
      createdAt: '2026-12-01T09:30:00.000Z',
      executedAt: null,
      denialReason: null,
      decisionReason: null,
      approval: {
        id: newId('approval'),
        requiredRole: 'tier2',
        status: 'pending',
        expiresAt: '2026-12-02T09:30:00.000Z',
        decidedBy: null,
        decidedAt: null,
        reason: null,
        ...approval,
      },
      ...action,
    },
  } satisfies ApprovalItem;
}

interface Shown {
  readonly approvalRequest: ApprovalItem;
  /** What stands beside a waiting request; a decided one has no panel. */
  readonly panel?: Partial<Pick<DecisionPanelProps, 'standing' | 'sending' | 'busy'>>;
}

const meta = {
  args: { approvalRequest: request(), panel: {} },
  render: ({ approvalRequest, panel }) => (
    <ul>
      <ApprovalCard approvalRequest={approvalRequest} policies={undefined}>
        {panel === undefined ? null : (
          <DecisionPanel
            approvalRequest={approvalRequest}
            standing={{ kind: 'open' }}
            sending={null}
            busy={false}
            onApprove={() => undefined}
            onReject={() => undefined}
            {...panel}
          />
        )}
      </ApprovalCard>
    </ul>
  ),
} satisfies Meta<Shown>;

export default meta;
type Story = StoryObj<Shown>;

export const Available: Story = {};

export const Approving: Story = { args: { panel: { sending: 'approve', busy: true } } };

export const RejectOnly: Story = {
  args: { panel: { standing: { kind: 'reject_only', requiredRole: 'tier2' } } },
};

export const OwnRequest: Story = {
  args: { panel: { standing: { kind: 'own', requiredRole: 'tier2' } } },
};

export const AlreadyDecided: Story = {
  args: { panel: { standing: { kind: 'closed', reason: 'already_decided' } } },
};

/** The server gave no effect, so nothing can be approved. */
export const WithoutEffect: Story = {
  args: { approvalRequest: request({ summary: null }) },
};

export const Rejected: Story = {
  render: ({ approvalRequest }) => (
    <ul>
      <ApprovalCard approvalRequest={approvalRequest} policies={undefined} />
    </ul>
  ),
  args: {
    approvalRequest: request(
      { status: 'rejected' },
      {
        status: 'rejected',
        decidedBy: person('Example Lead'),
        decidedAt: '2026-12-01T11:00:00.000Z',
        reason: 'The photo shows an older crack.',
      },
    ),
  },
};
