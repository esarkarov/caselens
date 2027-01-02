import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { ClausesSkeleton, PolicySkeleton } from './policy-skeleton';

const meta = { component: PolicySkeleton } satisfies Meta<typeof PolicySkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

/** The limits are there and only the clauses are read. */
export const LoadingClauses: Story = { render: () => <ClausesSkeleton /> };
