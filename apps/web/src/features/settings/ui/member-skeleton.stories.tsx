import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { MemberSkeleton } from './member-skeleton';

const meta = { component: MemberSkeleton } satisfies Meta<typeof MemberSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};
