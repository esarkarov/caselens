import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { LogSkeleton, SubjectSkeleton } from './log-skeleton';

const meta = { component: LogSkeleton } satisfies Meta<typeof LogSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const Subject: Story = { render: () => <SubjectSkeleton /> };
