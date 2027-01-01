'use client';

import { Button } from '@/shared/ui/button';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';

export interface StartRunDialogProps {
  readonly open: boolean;
  readonly confirmLabel: string;
  readonly onStay: () => void;
  readonly onConfirm: () => void;
}

/** Asked before a run that can replace a reply the person has changed. */
export const StartRunDialog = ({ open, confirmLabel, onStay, onConfirm }: StartRunDialogProps) => (
  <Modal
    open={open}
    title="Start a new run?"
    description="Your changes to the reply may be replaced."
    onDismiss={onStay}
  >
    <ModalActions>
      <ModalCancel>Stay</ModalCancel>
      <Button onClick={onConfirm}>{confirmLabel}</Button>
    </ModalActions>
  </Modal>
);
