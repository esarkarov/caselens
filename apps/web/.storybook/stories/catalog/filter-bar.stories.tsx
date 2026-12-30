import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const meta = {
  component: CatalogView,
  args: {
    parts: {
      filters: {
        type: 'FilterBar',
        props: {
          label: 'Filter the orders',
          statePath: '/filters',
          applyLabel: 'Show these orders',
          filters: [
            {
              kind: 'select',
              name: 'state',
              label: 'State',
              options: [
                { value: 'late', label: 'Late' },
                { value: 'lost', label: 'Lost' },
              ],
            },
            { kind: 'text', name: 'item', label: 'Item' },
            { kind: 'date', name: 'since', label: 'Ordered since' },
          ],
        },
      },
    },
  },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NothingChosen: Story = {};

export const Filled: Story = {
  args: { state: { filters: { state: 'late', item: 'Teapot', since: '2026-03-01' } } },
};
