import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CLAUSE, CatalogView, MISSING_CLAUSE } from '../../catalog-view';

const meta = {
  component: CatalogView,
  args: {
    parts: {
      policy: {
        type: 'PolicyCitation',
        props: {
          clauseId: CLAUSE,
          note: 'The parcel was 6 weekdays late, so the fee may go back.',
        },
      },
    },
  },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithReading: Story = {};

export const Loading: Story = {
  args: { host: { resolvePolicyClause: () => new Promise(() => undefined) } },
};

export const NotFound: Story = {
  args: { parts: { policy: { type: 'PolicyCitation', props: { clauseId: MISSING_CLAUSE } } } },
};

export const NotLoaded: Story = {
  args: { host: { resolvePolicyClause: () => Promise.reject(new Error('Invented failure')) } },
};
