import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ReasonDialog } from './reason-dialog';

const REASON = 'The photo shows a lid in the box.';

const meta = {
  component: ReasonDialog,
  args: {
    open: true,
    title: 'Reject this proposal?',
    description: 'Refund 12.00 USD on order EX-1001. Nothing is requested and nothing runs.',
    confirmLabel: 'Reject proposal',
    onConfirm: () => undefined,
    onDismiss: () => undefined,
  },
} satisfies Meta<typeof ReasonDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const WithoutReason: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const page = canvasElement.ownerDocument.body;
    const confirm = page.querySelector('button[type="submit"]');
    if (confirm === null) throw new Error('The dialog has no confirm button');
    await userEvent.click(confirm);
  },
};

const typeReason: Story['play'] = async ({ canvasElement, userEvent }) => {
  const field = canvasElement.ownerDocument.body.querySelector('textarea');
  if (field === null) throw new Error('The dialog has no field');
  await userEvent.type(field, REASON);
};

export const Filled: Story = { play: typeReason };

export const Sending: Story = { args: { sending: true } };

export const Failed: Story = {
  args: { problem: 'The server could not be reached. Nothing was rejected. Try again.' },
};

/** Nothing can be confirmed any more, but the text can still be copied. */
export const Ended: Story = { args: { ended: 'The case was closed.' } };
