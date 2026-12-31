import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import {
  Skeleton,
  SkeletonButton,
  SkeletonField,
  SkeletonHeading,
  SkeletonIcon,
  SkeletonLine,
  SkeletonPanel,
  SkeletonTable,
} from './skeleton';

const meta = {
  component: Skeleton,
  args: { children: <SkeletonLine className="w-48" /> },
} satisfies Meta<typeof Skeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Line: Story = {};

export const Heading: Story = { args: { children: <SkeletonHeading /> } };

/** An icon and an avatar. */
export const Icon: Story = {
  args: {
    className: 'flex items-center gap-4',
    children: (
      <>
        <SkeletonIcon />
        <SkeletonIcon className="size-8" />
      </>
    ),
  },
};

export const ButtonShape: Story = { args: { children: <SkeletonButton /> } };

export const Field: Story = { args: { children: <SkeletonField /> } };

export const Panel: Story = {
  args: {
    children: (
      <SkeletonPanel>
        <SkeletonLine className="w-32 text-queue-subject" />
        <SkeletonLine />
        <SkeletonLine className="w-3/4" />
        <SkeletonButton className="w-full" />
      </SkeletonPanel>
    ),
  },
};

export const Table: Story = {
  args: {
    children: (
      <SkeletonTable
        rows={3}
        columns={[
          { name: 'Name', cell: 'w-full py-2', lines: ['w-1/2', 'w-3/5'] },
          { name: 'Role', cell: 'py-2', lines: ['w-20'] },
        ]}
      />
    ),
  },
};
