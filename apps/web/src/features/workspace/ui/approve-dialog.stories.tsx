import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ApproveDialog } from './approve-dialog';

const SHORT =
  'Hello,\n\nWe are sorry that the lid was missing. We have refunded its price.\n\nCaseLens Example Shop';
const PARAGRAPH =
  'We checked your order EX-1001 from the day it was packed to the day it arrived, and we compared it with the photos that you sent us.';

const replyOf = (text: string) =>
  ({
    kind: 'reply',
    elementId: 'reply',
    surfaceRev: 1,
    offer: { actionId: 'sendReply', args: { body: text } },
    summary: 'Send this email reply to the customer',
    text,
  }) as const;

const meta = {
  component: ApproveDialog,
  args: {
    approval: replyOf(SHORT),
    warnings: [],
    sending: false,
    onConfirm: () => undefined,
    onCancel: () => undefined,
    onShow: () => undefined,
  },
} satisfies Meta<typeof ApproveDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Reply: Story = {};

/** The text scrolls in its own box, and the buttons stay in sight. */
export const LongReply: Story = {
  args: { approval: replyOf(Array.from({ length: 14 }, () => PARAGRAPH).join('\n\n')) },
};

export const Refund: Story = {
  args: {
    approval: {
      kind: 'action',
      elementId: 'refund',
      surfaceRev: 1,
      offer: {
        actionId: 'issueRefund',
        args: { orderId: 'EX-1001', amountMinor: 1200, currency: 'USD' },
      },
      summary: 'Refund 12.00 USD on order EX-1001',
      reason: 'The customer reported the missing lid within 14 days.',
    },
    warnings: ['warning'],
  },
};

/** After 10 seconds the dialog says that it takes longer, and it can be closed. */
export const SendingReply: Story = { args: { sending: true } };

export const ApprovingRefund: Story = { args: { ...Refund.args, sending: true } };
