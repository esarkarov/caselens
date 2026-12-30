import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView, ITEMS } from '../../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TwoOptions: Story = {
  args: {
    top: ['options'],
    parts: {
      options: { type: 'Grid', props: { columns: 2 }, children: ['refund', 'replace'] },
      refund: { type: 'Card', props: { title: 'Refund the lid' }, children: ['refund-text'] },
      'refund-text': { type: 'Text', props: { text: 'The customer keeps the teapot.' } },
      replace: { type: 'Card', props: { title: 'Send a new lid' }, children: ['replace-text'] },
      'replace-text': { type: 'Text', props: { text: 'The lid is in stock.' } },
    },
  },
};

export const FourNumbers: Story = {
  args: {
    top: ['numbers'],
    parts: {
      numbers: { type: 'Grid', props: { columns: 4 }, children: ['a', 'b', 'c', 'd'] },
      ...Object.fromEntries(
        ['a', 'b', 'c', 'd'].map((id) => [
          id,
          {
            type: 'Metric',
            props: { label: 'Earlier orders', datasetId: ITEMS, measure: { kind: 'count' } },
          },
        ]),
      ),
    },
  },
};
