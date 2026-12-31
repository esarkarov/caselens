import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Inbox, SearchX } from 'lucide-react';

import { Button } from './button';
import { EmptyState } from './empty-state';

const meta = {
  component: EmptyState,
  args: {
    icon: Inbox,
    children: 'No case yet.',
    detail: 'The cases of your organization appear here.',
  },
} satisfies Meta<typeof EmptyState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NothingYet: Story = {};

export const NoMatch: Story = {
  args: {
    icon: SearchX,
    children: 'No case is assigned to you.',
    detail: 'The list shows only the cases assigned to you.',
    action: (
      <Button variant="outline" size="small">
        Show all cases
      </Button>
    ),
  },
};
