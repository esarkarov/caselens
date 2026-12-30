import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryKindOfValue: Story = {
  args: {
    parts: {
      facts: {
        type: 'KeyValueList',
        props: {
          title: 'Case facts',
          items: [
            { label: 'Customer', value: { kind: 'text', text: 'customer@shop.example' } },
            { label: 'Parcels', value: { kind: 'number', value: 1200 } },
            {
              label: 'Order total',
              value: { kind: 'money', amountMinor: 123450, currency: 'USD' },
            },
            { label: 'Promised', value: { kind: 'date', value: '2026-11-20' } },
            { label: 'Delivered', value: { kind: 'datetime', value: '2026-11-30T13:05:00Z' } },
            { label: 'Policies', value: { kind: 'link', text: 'All policies', href: '/policies' } },
            {
              label: 'Help page',
              value: { kind: 'link', text: 'Late parcels', href: 'https://help.example/late' },
            },
            {
              label: 'Other page',
              value: { kind: 'link', text: 'Not allowed', href: 'https://other.example/' },
            },
          ],
        },
      },
    },
  },
};

export const LongText: Story = {
  args: {
    parts: {
      facts: {
        type: 'KeyValueList',
        props: {
          items: [
            {
              label: 'What the customer wrote',
              value: {
                kind: 'text',
                text: 'The teapot is lovely, but the box held no lid, and I looked twice.',
              },
            },
            {
              label: 'Tracking',
              value: { kind: 'text', text: 'EXAMPLE'.repeat(12) },
            },
          ],
        },
      },
    },
  },
};
