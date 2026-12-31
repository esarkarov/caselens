import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { LoadingRows } from './loading-rows';

const meta = { component: LoadingRows } satisfies Meta<typeof LoadingRows>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithItsSentence: Story = {
  render: () => (
    <div className="flex flex-col gap-4">
      <p role="status" className="text-body text-ink2">
        Loading members…
      </p>
      <LoadingRows />
    </div>
  ),
};
