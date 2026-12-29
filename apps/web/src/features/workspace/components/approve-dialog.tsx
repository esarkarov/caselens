'use client';

import { useRef } from 'react';

import { Button } from '@/shared/ui/button';
import { Modal, ModalCancel } from '@/shared/ui/modal';
import { unbroken } from '@/shared/ui/unbroken';

import type { PendingApproval } from '../hooks/use-workspace-commands';
import { showPassage } from '../utils/passages';
import { PassageLink } from './passage-link';

export interface ApproveDialogProps {
  readonly approval: PendingApproval | null;
  /** The warnings of the view on the screen, in reading order. */
  readonly warnings: readonly string[];
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** Closes the dialog and leads to the passage. */
  readonly onShow: (elementId: string) => void;
}

/** The last look before an action that may run at once. Nothing is sent before Approve. */
export function ApproveDialog({
  approval,
  warnings,
  onConfirm,
  onCancel,
  onShow,
}: ApproveDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [firstWarning] = warnings;
  const one = warnings.length === 1;
  return (
    <Modal
      open={approval !== null}
      title={`${approval?.summary ?? ''}?`}
      description="The server checks your limit. Within it, the action runs at once."
      initialFocus={cancel}
      onDismiss={onCancel}
      focusAfterDismiss={(opener) => {
        // The card draws no buttons any more once the server would not take its action.
        if (opener?.isConnected === true) opener.focus();
        else if (approval !== null) showPassage(approval.elementId);
      }}
    >
      {approval?.reason == null ? null : (
        <div>
          <p className="text-label font-semibold text-ink">Agent&apos;s reason</p>
          <p className="wrap-break-word whitespace-pre-line text-ink2">
            {unbroken(approval.reason)}
          </p>
        </div>
      )}
      {firstWarning === undefined ? null : (
        <p>
          <PassageLink elementId={firstWarning} onShow={onShow}>
            {one ? '1 warning in this view.' : `${String(warnings.length)} warnings in this view.`}
          </PassageLink>{' '}
          {one ? 'Read it before you decide.' : 'Read them before you decide.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <ModalCancel ref={cancel} />
        <Button onClick={onConfirm}>Approve</Button>
      </div>
    </Modal>
  );
}
