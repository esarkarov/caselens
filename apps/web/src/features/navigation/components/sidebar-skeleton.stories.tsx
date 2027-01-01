import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { AccountSkeleton, NavigationSkeleton } from './sidebar-skeleton';

const meta = {
  component: NavigationSkeleton,
  decorators: [
    (Story) => (
      <div data-nav-surface="" className="w-54 bg-nav p-3 text-navink">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof NavigationSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Links: Story = {};

export const Account: Story = { render: () => <AccountSkeleton /> };
