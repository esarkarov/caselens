'use client';

import { ReasonDialog } from '@/shared/ui/reason-dialog';

import type { PendingRejection } from '../rejection-end';

export interface RejectDialogProps {
  readonly rejection: PendingRejection | null;
  /** What became of the request while the reason was being typed. */
  readonly ended: string | null;
  readonly onConfirm: (reason: string) => void;
  readonly onCancel: () => void;
}

const ASK = 'Say why you reject it. Nothing runs, and the agent is told your reason.';

/** Asks the requester why before a reject is sent; nothing is sent without a reason. */
export function RejectDialog({ rejection, ended, onConfirm, onCancel }: RejectDialogProps) {
  return (
    <ReasonDialog
      open={rejection !== null}
      ended={ended}
      title="Reject this request"
      description={rejection?.summary == null ? ASK : `${rejection.summary}. ${ASK}`}
      confirmLabel="Reject request"
      onConfirm={onConfirm}
      onDismiss={onCancel}
      focusAfterDismiss={(opener) => {
        // A cancel from the card is answered by the notice, which takes focus itself.
        if (rejection?.source === 'panel') opener?.focus();
      }}
    />
  );
}
