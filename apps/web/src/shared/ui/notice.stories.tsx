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

/** A quiet line with room for the answer, so that nothing moves when it comes. */
export const Sending: Story = {
  args: {
    notice: {
      id: 1,
      tone: 'sending',
      text: 'Sending your decision… Refund 12.00 USD on order EX-1001',
      roomFor: 'The server ran the action. Refund 12.00 USD on order EX-1001',
    },
  },
};

export const Progress: Story = {
  args: {
    notice: { id: 1, tone: 'progress', text: 'Waiting for approval. Nothing has run yet.' },
  },
};

/** Nobody knows the result, so it is neither a success nor a failure. */
export const Warning: Story = {
  args: {
    notice: {
      id: 1,
      tone: 'warning',
      text: 'The server had an error, so the result is not known. Check the case before you try again.',
    },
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
