import type { Meta, StoryObj } from '@storybook/nextjs-vite';

import { Button } from './button';
import { Modal, ModalCancel } from './modal';

const meta = {
  component: Modal,
  args: {
    open: true,
    title: 'Approve refund of 12.00 USD on order EX-1001?',
    description: 'The server runs the refund at once. It cannot be taken back here.',
    onDismiss: () => undefined,
    children: (
      <div className="flex flex-wrap justify-end gap-2.5">
        <ModalCancel />
        <Button>Approve refund</Button>
      </div>
    ),
  },
} satisfies Meta<typeof Modal>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Cancel comes first and has the focus. */
export const Confirm: Story = {};

export const LongText: Story = {
  args: {
    title: 'Approve the refund for a customer whose order number is EX-1001-2026-03-02-LONG?',
    description: 'The customer reported the missing lid two days after the delivery. '.repeat(8),
  },
};
