import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AuditFiltersSkeleton, AuditSkeleton } from './audit-skeleton';

const meta = { component: AuditSkeleton } satisfies Meta<typeof AuditSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loading: Story = {};

export const Filters: Story = { render: () => <AuditFiltersSkeleton /> };
