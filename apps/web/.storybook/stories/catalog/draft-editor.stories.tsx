import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { CatalogView } from '../../catalog-view';

const BODY =
  'Hello,\n\nWe are sorry that the lid was missing. We have asked for a refund of its price.\n\nCaseLens Example Shop';

const meta = {
  component: CatalogView,
  args: {
    parts: {
      reply: {
        type: 'DraftEditor',
        props: {
          title: 'Reply to the customer',
          action: { actionId: 'sendReply', args: { body: BODY } },
        },
      },
    },
  },
} satisfies Meta<typeof CatalogView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** On a phone the draft is closed until a person opens it. */
export const Reply: Story = {};

/** The text is no longer the agent's, so its label goes. */
export const Edited: Story = {
  play: async ({ canvas, userEvent }) => {
    const open = canvas.queryByRole('button', { name: 'Read and edit the draft' });
    if (open !== null) await userEvent.click(open);
    await userEvent.type(canvas.getByLabelText('Draft text'), ' Thank you.');
    await canvas.findByText(/^You changed the draft/);
  },
};

/** After "Send reply…": locked and calm, because the card cannot know whether a dialog is open. */
export const Locked: Story = {
  play: async ({ canvas, userEvent }) => {
    const open = canvas.queryByRole('button', { name: 'Read and edit the draft' });
    if (open !== null) await userEvent.click(open);
    await canvas.findByText('Send this email reply to the customer');
    await userEvent.click(canvas.getByRole('button', { name: 'Send reply…' }));
    await canvas.findByText('Nothing is done until the result is shown.');
  },
};

export const InternalNote: Story = {
  args: {
    parts: {
      note: {
        type: 'DraftEditor',
        props: {
          title: 'Note for the next shift',
          channel: 'note',
          action: { actionId: 'addNote', args: { body: 'Waiting for a photo of the box.' } },
        },
      },
    },
    host: { describeAction: () => Promise.resolve('Add this note to the case') },
  },
};

export const EffectUnavailable: Story = {
  args: { host: { describeAction: () => Promise.resolve(null) } },
};
