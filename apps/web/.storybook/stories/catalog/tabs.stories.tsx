import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView, ITEMS } from '../../catalog-view';

const meta = {
  component: CatalogView,
  args: {
    top: ['tabs'],
    parts: {
      tabs: {
        type: 'Tabs',
        props: {
          label: 'Evidence',
          tabs: [
            { label: 'Summary' },
            { label: 'Items of the order' },
            { label: 'What is unclear' },
          ],
        },
        children: ['summary', 'items', 'unclear'],
      },
      summary: { type: 'Text', props: { text: 'The teapot arrived without its lid.' } },
      items: {
        type: 'DataTable',
        props: { datasetId: ITEMS, caption: 'Items', columns: [{ key: 'item', label: 'Item' }] },
      },
      unclear: { type: 'Text', props: { text: 'No photo was sent.', tone: 'muted' } },
    },
  },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const FirstOpen: Story = {};

export const SecondOpen: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('tab', { name: 'Items of the order' }));
    await canvas.findByText('Teapot lid, size 1');
  },
};
