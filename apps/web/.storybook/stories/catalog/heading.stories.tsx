import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryLevel: Story = {
  args: {
    parts: {
      two: { type: 'Heading', props: { text: 'Order EX-1001 arrived late', level: 2 } },
      three: { type: 'Heading', props: { text: 'What the carrier recorded', level: 3 } },
      four: { type: 'Heading', props: { text: 'After the promised day', level: 4 } },
    },
  },
};
