import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { UsageRangeForm } from './usage-range-form';

const meta = {
  component: UsageRangeForm,
  args: { initial: { from: '', through: '' }, onApply: () => undefined },
} satisfies Meta<typeof UsageRangeForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const Filled: Story = { args: { initial: { from: '2026-11-01', through: '2026-11-30' } } };

export const WithError: Story = {
  args: { initial: { from: '2026-11-30', through: '2026-11-01' } },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Show usage' }));
    await canvas.findByText('The last day must be the first day or later.');
  },
};
