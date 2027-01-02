import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionStanding } from '../models/decision';
import type { DecisionInFlight } from '../models/queue';
import { createApprovalRequest, type ApprovalItemChanges } from '../testing/approval-request';
import { ApprovalCard } from './approval-card';
import { DecisionPanel } from './decision-panel';

function createPerson(name: string) {
  return { userId: globalThis.crypto.randomUUID(), name };
}

function createExampleRequest({ action, approval }: ApprovalItemChanges = {}) {
  return createApprovalRequest({
    caseRef: 'EX-CASE-1',
    action: {
      args: { orderId: 'EX-1001', amountMinor: 41_050, currency: 'USD' },
      summary: 'Refund 410.50 USD on order EX-1001',
      requestedBy: createPerson('Example Agent'),
      createdAt: '2026-12-01T09:30:00.000Z',
      ...action,
    },
    approval: { expiresAt: '2026-12-02T09:30:00.000Z', ...approval },
  });
}

const waitingRequest = createExampleRequest();

interface ApprovalCardStoryProps {
  approvalRequest: ApprovalRequest;
  standing: DecisionStanding;
  decisionInFlight: DecisionInFlight | null;
}

const meta = {
  args: {
    approvalRequest: waitingRequest,
    standing: { kind: 'open' },
    decisionInFlight: null,
  },
  render: ({ approvalRequest, standing, decisionInFlight }) => (
    <ul>
      <ApprovalCard approvalRequest={approvalRequest} policies={undefined}>
        <DecisionPanel
          approvalRequest={approvalRequest}
          standing={standing}
          decisionInFlight={decisionInFlight}
          onStartDecision={() => undefined}
        />
      </ApprovalCard>
    </ul>
  ),
} satisfies Meta<Readonly<ApprovalCardStoryProps>>;

export default meta;
type Story = StoryObj<Readonly<ApprovalCardStoryProps>>;

export const Available: Story = {};

export const Approving: Story = {
  args: { decisionInFlight: { requestId: waitingRequest.id, kind: 'approve' } },
};

export const RejectOnly: Story = {
  args: { standing: { kind: 'reject_only', requiredRole: 'tier2' } },
};

export const OwnRequest: Story = {
  args: { standing: { kind: 'own', requiredRole: 'tier2' } },
};

export const AlreadyDecided: Story = {
  args: { standing: { kind: 'closed', reason: 'already_decided' } },
};

export const WithoutEffect: Story = {
  args: { approvalRequest: createExampleRequest({ action: { summary: null } }) },
};

export const Rejected: Story = {
  render: ({ approvalRequest }) => (
    <ul>
      <ApprovalCard approvalRequest={approvalRequest} policies={undefined} />
    </ul>
  ),
  args: {
    approvalRequest: createExampleRequest({
      action: { status: 'rejected' },
      approval: {
        status: 'rejected',
        decidedBy: createPerson('Example Lead'),
        decidedAt: '2026-12-01T11:00:00.000Z',
        reason: 'The photo shows an older crack.',
      },
    }),
  },
};
