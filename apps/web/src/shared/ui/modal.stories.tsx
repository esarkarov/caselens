import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Button } from './button';
import { Message } from './message';
import { Modal, ModalActions, ModalCancel } from './modal';

const meta = {
  component: Modal,
  args: {
    open: true,
    title: 'Approve refund of 12.00 USD on order EX-1001?',
    description: 'The server runs the refund at once. It cannot be taken back here.',
    onDismiss: () => undefined,
    children: (
      <ModalActions>
        <ModalCancel />
        <Button>Approve refund</Button>
      </ModalActions>
    ),
  },
} satisfies Meta<typeof Modal>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Cancel comes first and has the focus. */
export const Confirm: Story = {};

/** What the person would lose is part of the description. */
export const WithAWarning: Story = {
  args: {
    title: 'Sign out?',
    description: 'You will be signed out in every tab of this browser.',
    warning: 'Text you have not sent will be lost.',
    children: (
      <ModalActions>
        <ModalCancel>Stay</ModalCancel>
        <Button>Sign out</Button>
      </ModalActions>
    ),
  },
};

/** Its request is on its way: nothing closes it until the answer comes. */
export const Locked: Story = {
  args: {
    ...WithAWarning.args,
    warning: undefined,
    locked: true,
    children: (
      <ModalActions>
        <ModalCancel locked>Stay</ModalCancel>
        <Button pending pendingWords="Signing out…">
          Sign out
        </Button>
      </ModalActions>
    ),
  },
};

export const AfterAnError: Story = {
  args: {
    ...WithAWarning.args,
    warning: undefined,
    children: (
      <>
        <Message
          tone="warning"
          title="Result not known."
          detail="The server did not confirm that you are signed out. Try again."
        />
        <ModalActions>
          <ModalCancel>Stay</ModalCancel>
          <Button>Try again</Button>
        </ModalActions>
      </>
    ),
  },
};

export const LongText: Story = {
  args: {
    title: 'Approve the refund for a customer whose order number is EX-1001-2026-03-02-LONG?',
    description: 'The customer reported the missing lid two days after the delivery. '.repeat(8),
  },
};
