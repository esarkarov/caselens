import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryTone: Story = {
  args: {
    parts: Object.fromEntries(
      ['neutral', 'info', 'success', 'warning', 'danger'].map((tone) => [
        tone,
        {
          type: 'Card',
          props: {
            tone,
            title: `The lid is missing, tone ${tone}`,
            description: 'Reported two days after delivery.',
          },
        },
      ]),
    ),
  },
};

export const LongText: Story = {
  args: {
    top: ['card'],
    parts: {
      card: {
        type: 'Card',
        props: {
          title:
            'A title that goes on for longer than a phone is wide, with order EX-1001-2026-03-02',
          description: 'The customer looked in the box twice and found no lid. '.repeat(4),
        },
        children: ['text'],
      },
      text: { type: 'Text', props: { text: 'The text inside the card.' } },
    },
  },
};
