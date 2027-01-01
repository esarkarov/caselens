import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView, LATE_ORDER, LONG_DELAY, NEVER_ANSWERS } from '../../catalog-view';

const meta = {
  component: CatalogView,
  args: { parts: { count: { type: 'WeekdayCount', props: { orderDatasetId: LATE_ORDER } } } },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SixWeekdays: Story = {};

export const Loading: Story = {
  args: { parts: { count: { type: 'WeekdayCount', props: { orderDatasetId: NEVER_ANSWERS } } } },
};

/** The agent asks about a day; the count of the server stays. */
export const WithQuestion: Story = {
  args: {
    parts: {
      count: {
        type: 'WeekdayCount',
        props: {
          orderDatasetId: LATE_ORDER,
          questionedDates: [
            { date: '2026-11-26', reason: 'A public holiday. The policy does not name it.' },
          ],
        },
      },
    },
  },
};

export const LongDelay: Story = {
  args: { parts: { count: { type: 'WeekdayCount', props: { orderDatasetId: LONG_DELAY } } } },
};
