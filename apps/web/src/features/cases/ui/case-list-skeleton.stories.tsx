import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CaseListSkeleton } from './case-list-skeleton';

const meta = { component: CaseListSkeleton } satisfies Meta<typeof CaseListSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A table from 760 px on, a list below. */
export const Loading: Story = {};
