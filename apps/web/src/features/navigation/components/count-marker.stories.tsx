import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CountMarker } from './count-marker';

const meta = {
  component: CountMarker,
  args: { count: '2' },
  render: ({ count }) => (
    <p className="flex text-body">
      Approvals, {count} waiting <CountMarker count={count} />
    </p>
  ),
} satisfies Meta<typeof CountMarker>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Waiting: Story = {};

export const Many: Story = { args: { count: '20+' } };
