import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WrappingRow: Story = {
  args: {
    top: ['row'],
    parts: {
      row: {
        type: 'Stack',
        props: { direction: 'row', gap: 'sm', align: 'center', wrap: true },
        children: ['name', 'late', 'paid', 'open'],
      },
      name: { type: 'Text', props: { text: 'Order EX-1001' } },
      late: { type: 'Badge', props: { label: 'Late by 10 calendar days', tone: 'warning' } },
      paid: { type: 'Badge', props: { label: 'Paid', tone: 'success' } },
      open: { type: 'Badge', props: { label: 'Waiting for a person' } },
    },
  },
};
