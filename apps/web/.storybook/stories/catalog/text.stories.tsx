import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const TONES = ['default', 'muted', 'success', 'warning', 'danger'];
const SENTENCE = 'The policy does not say whether 26 November 2026 counts as a business day.';

const inEveryTone = (size: string) =>
  Object.fromEntries(
    TONES.map((tone) => [tone, { type: 'Text', props: { text: SENTENCE, tone, size } }]),
  );

const meta = { component: CatalogView } satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Only the warning has the yellow marker: a person must read it. */
export const EveryTone: Story = { args: { parts: inEveryTone('md') } };

export const EveryToneSmall: Story = { args: { parts: inEveryTone('sm') } };
