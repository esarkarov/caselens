import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { RequestSkeleton } from './request-skeleton';

const meta = {
  component: RequestSkeleton,
  args: { waiting: true },
} satisfies Meta<typeof RequestSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {};

/** A decided request has no panel. */
export const Decided: Story = { args: { waiting: false } };
