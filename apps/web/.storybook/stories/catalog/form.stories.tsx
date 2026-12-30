import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const RETURNED = 'Send the teapot back before the refund.';

const meta = {
  component: CatalogView,
  args: {
    parts: {
      form: {
        type: 'Form',
        props: {
          title: 'What is missing',
          description: 'The agent needs these facts before it can go on.',
          statePath: '/facts',
          submitLabel: 'Send the facts',
          fields: [
            {
              kind: 'select',
              name: 'wish',
              label: 'What the customer wants',
              required: true,
              help: 'Ask the customer if you are not sure.',
              options: [
                { value: 'lid', label: 'A new lid' },
                { value: 'return', label: 'To return the teapot' },
              ],
            },
            {
              kind: 'textarea',
              name: 'words',
              label: 'In the words of the customer',
              help: 'At most 500 characters.',
            },
            { kind: 'email', name: 'email', label: 'Email', help: 'Only if it has changed.' },
            { kind: 'number', name: 'parts', label: 'Missing parts', integer: true, min: 1 },
            { kind: 'date', name: 'seen', label: 'First seen on' },
            {
              kind: 'checkbox',
              name: 'photo',
              label: 'I have seen a photo',
              required: true,
              help: 'The policy asks for one.',
            },
          ],
        },
      },
      returned: {
        type: 'Text',
        props: { text: RETURNED },
        visibleWhen: { path: '/facts/wish', equals: 'return' },
      },
    },
  },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryKindOfField: Story = {};

export const WithErrors: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByLabelText('Email'), 'not an address');
    await userEvent.click(canvas.getByRole('button', { name: 'Send the facts' }));
    await canvas.findByText('Check 3 fields below.');
  },
};

/** The sentence below the form is there only for this answer. */
export const SentWithFollowingPart: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.selectOptions(canvas.getByLabelText(/What the customer wants/), 'return');
    await userEvent.click(canvas.getByLabelText(/I have seen a photo/));
    await userEvent.click(canvas.getByRole('button', { name: 'Send the facts' }));
    await canvas.findByText(RETURNED);
  },
};
