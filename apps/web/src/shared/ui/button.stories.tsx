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

export const Disabled: Story = { args: { disabled: true, children: 'Approving…' } };

/** Stays focusable, and the reason is its description. */
export const DisabledWithReason: Story = {
  args: { disabledReason: 'The server gave no effect to approve.' },
};
