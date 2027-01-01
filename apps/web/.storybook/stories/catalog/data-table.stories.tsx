import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import {
  CatalogView,
  EMPTY,
  INVENTED_HOST,
  ITEMS,
  NEVER_ANSWERS,
  UNREADABLE,
} from '../../catalog-view';

const tableOf = (datasetId: string) => ({
  items: {
    type: 'DataTable',
    props: {
      datasetId,
      caption: 'Items of the order',
      pageSize: 5,
      selectable: true,
      columns: [
        { key: 'item', label: 'Item' },
        { key: 'quantity', label: 'Quantity', kind: 'number' },
        { key: 'price', label: 'Price', kind: 'money' },
        { key: 'ordered', label: 'Ordered', kind: 'date' },
        { key: 'packed', label: 'Packed', kind: 'datetime' },
        { key: 'state', label: 'State', kind: 'badge' },
      ],
    },
  },
});

const meta = {
  component: CatalogView,
  args: { parts: tableOf(ITEMS) },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Every kind of column, five rows to a page, one row to choose. */
export const EveryKindOfColumn: Story = {};

export const SortedOnTheLastPage: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Next page' }));
    await canvas.findByText('Rows 6–10 of 12');
    await userEvent.click(canvas.getByRole('button', { name: 'Next page' }));
    await canvas.findByText('Rows 11–12 of 12');
    await userEvent.click(canvas.getByRole('button', { name: 'Price' }));
    await userEvent.click(canvas.getByRole('radio', { name: 'Select row 12' }));
  },
};

/** The table keeps its height while the next page loads, and the button says so. */
export const LoadingTheNextPage: Story = {
  args: {
    host: {
      loadDatasetPage: (id, cursor, limit) =>
        cursor === null
          ? INVENTED_HOST.loadDatasetPage(id, cursor, limit)
          : new Promise(() => undefined),
    },
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Next page' }));
    await canvas.findByRole('button', { name: 'Loading…' });
  },
};

export const Loading: Story = { args: { parts: tableOf(NEVER_ANSWERS) } };

export const Empty: Story = { args: { parts: tableOf(EMPTY) } };

export const NotLoaded: Story = { args: { parts: tableOf(UNREADABLE) } };
