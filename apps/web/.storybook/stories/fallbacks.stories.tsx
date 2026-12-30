import { catalogRegistry, createRegistry } from '@caselens/renderer';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../catalog-view';

const after = { type: 'Text', props: { text: 'The rest of the view stays.' } };

/** What stands in place of a part that can't be shown. The tag tells the check to expect it. */
const meta = {
  component: CatalogView,
  tags: ['fallback'],
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const UnknownComponent: Story = {
  args: { parts: { unknown: { type: 'Hologram' }, after } },
};

export const InvalidContent: Story = {
  args: { parts: { heading: { type: 'Heading', props: { text: '' } }, after } },
};

/** A property from a newer server asks for a reload. */
export const UnknownProperty: Story = {
  args: { parts: { heading: { type: 'Heading', props: { text: 'Late', colour: 'red' } }, after } },
};

const text = catalogRegistry.get('Text@1');

function Broken(): never {
  throw new Error('Invented failure');
}

export const DisplayError: Story = {
  args: {
    parts: { heading: { type: 'Heading', props: { text: 'Late' } }, broken: after },
    registry: createRegistry([
      ...catalogRegistry,
      ...(text === undefined ? [] : [['Text@1', { ...text, Component: Broken }] as const]),
    ]),
  },
  /** React reports what the renderer catches. The tag tells the check to expect exactly that. */
  tags: ['reported-error'],
};

export const StillLoading: Story = {
  args: { top: ['pending', 'after'], parts: { after } },
};
