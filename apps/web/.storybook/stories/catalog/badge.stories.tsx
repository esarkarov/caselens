import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const LABELS = {
  neutral: 'Received',
  info: 'In transit',
  success: 'Delivered',
  warning: 'Late',
  danger: 'Lost',
};

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No tone is yellow: a badge is a status, not a call to look. */
export const EveryTone: Story = {
  args: {
    parts: Object.fromEntries(
      Object.entries(LABELS).map(([tone, label]) => [
        tone,
        { type: 'Badge', props: { label, tone } },
      ]),
    ),
  },
};
