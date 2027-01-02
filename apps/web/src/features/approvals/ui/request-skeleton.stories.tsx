import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { RequestSkeleton } from './request-skeleton';

const meta = {
  component: RequestSkeleton,
  args: { isWaiting: true },
} satisfies Meta<typeof RequestSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {};

export const Decided: Story = { args: { isWaiting: false } };
