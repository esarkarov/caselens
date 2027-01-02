'use client';

import { Button } from '@/shared/ui/button';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';

import type { UnsentChanges } from '../models/unsent-changes';
import { describeUnsentChanges } from '../utils/explain-unsent-changes';

export interface StartRunDialogProps {
  readonly open: boolean;
  /** What the run may replace; null until the question was asked once. */
  readonly changes: UnsentChanges | null;
  readonly confirmLabel: string;
  readonly onStay: () => void;
  readonly onConfirm: () => void;
}

/** Asked before a run that can replace a reply, note or form the person has changed. */
export const StartRunDialog = ({
  open,
  changes,
  confirmLabel,
  onStay,
  onConfirm,
}: StartRunDialogProps) => (
  <Modal
    open={open}
    title="Start a new run?"
    description={changes === null ? '' : describeUnsentChanges(changes)}
    onDismiss={onStay}
  >
    <ModalActions>
      <ModalCancel>Stay</ModalCancel>
      <Button onClick={onConfirm}>{confirmLabel}</Button>
    </ModalActions>
  </Modal>
);
