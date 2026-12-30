import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Notice } from './notice';

const meta = {
  component: Notice,
  args: {
    label: 'Action result',
    notice: { id: 1, tone: 'success', text: 'Done: Refund 12.00 USD on order EX-1001.' },
  },
} satisfies Meta<typeof Notice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Success: Story = {};

export const Progress: Story = {
  args: {
    notice: { id: 1, tone: 'progress', text: 'Waiting for approval. Nothing has run yet.' },
  },
};

export const Problem: Story = {
  args: {
    notice: { id: 1, tone: 'problem', text: 'Failed. Nothing changed. You can try it again.' },
  },
};

export const LongText: Story = {
  args: {
    notice: { id: 1, tone: 'problem', text: `Not done: ${'averylongword'.repeat(12)}.` },
  },
};
