import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import {
  ActivitySkeleton,
  ReadingLineSkeleton,
  RecordSkeleton,
  StateSkeleton,
  TitleSkeleton,
  ViewSkeleton,
} from './workspace-skeleton';

const meta = { component: ViewSkeleton } satisfies Meta<typeof ViewSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CaseView: Story = {};

export const Record: Story = {
  render: () => (
    <div className="text-side-pane">
      <RecordSkeleton />
    </div>
  ),
};

export const Activity: Story = {
  render: () => (
    <div className="text-side-pane">
      <ActivitySkeleton />
    </div>
  ),
};

export const Header: Story = {
  render: () => (
    <div className="flex flex-col gap-3 text-body">
      <div className="text-case-title">
        <TitleSkeleton />
      </div>
      <StateSkeleton />
      <ReadingLineSkeleton />
    </div>
  ),
};
