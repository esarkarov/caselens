import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView, ITEMS, NEVER_ANSWERS, UNREADABLE } from '../../catalog-view';

const metricOf = (datasetId: string) => ({
  orders: {
    type: 'Metric',
    props: {
      label: 'Earlier orders',
      datasetId,
      measure: { kind: 'count' },
      hint: 'Counted by the server',
    },
  },
});

const meta = {
  component: CatalogView,
  args: { parts: metricOf(ITEMS) },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Count: Story = {};

export const Loading: Story = { args: { parts: metricOf(NEVER_ANSWERS) } };

export const NotLoaded: Story = { args: { parts: metricOf(UNREADABLE) } };
