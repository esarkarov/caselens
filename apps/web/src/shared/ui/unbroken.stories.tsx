import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { unbroken } from './unbroken';

const meta = {
  args: { text: 'Refund 12.00 USD on order EX-1001, delivered on 2026-03-02.' },
  render: ({ text }) => (
    <p className="text-body" style={{ maxWidth: '14rem' }}>
      {unbroken(text)}
    </p>
  ),
} satisfies Meta<{ text: string }>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The order number and the date never break at their hyphens. */
export const InANarrowColumn: Story = {};

export const LongReference: Story = { args: { text: `Order ${'EX-1001-'.repeat(12)}.` } };
