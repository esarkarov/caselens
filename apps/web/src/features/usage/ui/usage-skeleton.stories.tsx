import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { UsageFormSkeleton, UsageSkeleton } from './usage-skeleton';

const meta = { component: UsageSkeleton } satisfies Meta<typeof UsageSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const DaysForm: Story = { render: () => <UsageFormSkeleton /> };
