import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Button } from './button';

const meta = {
  component: Button,
  args: { children: 'Approve refund' },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};

export const Outline: Story = { args: { variant: 'outline', children: 'Reject…' } };

export const Quiet: Story = { args: { variant: 'quiet', children: 'Show the record' } };

export const Small: Story = { args: { size: 'small', variant: 'outline', children: 'Try again' } };

export const Disabled: Story = { args: { disabled: true } };

/** Its request is on its way: the same width as `BeforePending`, and it keeps the focus. */
export const Pending: Story = { args: { pending: true, pendingWords: 'Approving…' } };

export const BeforePending: Story = { args: { pendingWords: 'Approving…' } };

export const PendingOutline: Story = {
  args: {
    pending: true,
    pendingWords: 'Trying again…',
    variant: 'outline',
    size: 'small',
    children: 'Try again',
  },
};

/** Stays focusable, and the reason is its description. */
export const DisabledWithReason: Story = {
  args: { disabledReason: 'The server gave no effect to approve.' },
};
