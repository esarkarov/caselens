import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const REFUND = {
  type: 'ApprovalCard',
  props: {
    title: 'Refund the price of the lid',
    rationale: 'The customer reported the missing lid within 14 days, so the policy covers it.',
    action: {
      actionId: 'issueRefund',
      args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
    },
  },
};

const meta = {
  component: CatalogView,
  args: { parts: { refund: REFUND } },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Available: Story = {};

/** The link above the buttons leads to the marked sentence, wherever it stands. */
export const WithWarning: Story = {
  args: {
    parts: {
      refund: REFUND,
      warning: {
        type: 'Text',
        props: { text: 'No photo was sent. Ask for one first.', tone: 'warning' },
      },
    },
  },
};

export const Clicked: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: /^Approve Refund/ }));
    await canvas.findByText('Nothing is done until the result is shown.');
  },
};

export const EffectLoading: Story = {
  args: { host: { describeAction: () => new Promise(() => undefined) } },
};

/** Approve stays focusable and says why it can't be used. */
export const EffectUnavailable: Story = {
  args: { host: { describeAction: () => Promise.resolve(null) } },
};
