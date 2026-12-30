import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CLAUSE, CatalogView, LATE_ORDER, SCANS } from '../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * The margin says who is speaking: record, policy, the agent's reading, CaseLens, the agent's
 * question, a proposal and a draft. On a narrow page the names stand above. What a person decided
 * is in the stories of `rejected-proposal` and `approval-card`.
 */
export const EveryAuthor: Story = {
  args: {
    parts: {
      title: { type: 'Heading', props: { text: 'The parcel came after the promise' } },
      record: {
        type: 'Timeline',
        props: {
          datasetId: SCANS,
          caption: 'Scans of the parcel',
          timeField: 'at',
          titleField: 'status',
          orderDatasetId: LATE_ORDER,
        },
      },
      policy: {
        type: 'PolicyCitation',
        props: { clauseId: CLAUSE, note: 'Six weekdays are more than five.' },
      },
      count: {
        type: 'WeekdayCount',
        props: {
          orderDatasetId: LATE_ORDER,
          questionedDates: [{ date: '2026-11-26', reason: 'It may be a public holiday.' }],
        },
      },
      warning: {
        type: 'Text',
        props: { text: 'Check whether 26 November 2026 counts.', tone: 'warning' },
      },
      proposal: {
        type: 'ApprovalCard',
        props: {
          title: 'Refund the shipping fee',
          rationale: 'The delivery was later than the policy allows.',
          action: {
            actionId: 'issueRefund',
            args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
          },
        },
      },
      draft: {
        type: 'DraftEditor',
        props: {
          title: 'Reply to the customer',
          action: { actionId: 'sendReply', args: { body: 'We are sorry for the delay.' } },
        },
      },
    },
  },
};
