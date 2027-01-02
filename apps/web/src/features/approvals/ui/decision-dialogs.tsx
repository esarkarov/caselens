'use client';

import type { ApprovalDecisionRequest } from '@caselens/contracts';

import { Button } from '@/shared/ui/button';
import { Modal, ModalActions, ModalCancel, type ModalProps } from '@/shared/ui/modal';
import { ReasonDialog } from '@/shared/ui/reason-dialog';

import type { AskedDecision } from '../models/asked-decision';
import { decisionWords } from '../utils/decision-words';

export interface DecisionDialogsProps extends Pick<ModalProps, 'onDismiss' | 'focusAfterDismiss'> {
  /** The decision to confirm, or null while both dialogs are closed. */
  readonly asked: AskedDecision | null;
  /** The request was decided elsewhere or expired while the reason is being typed. */
  readonly left: boolean;
  readonly onConfirm: (request: ApprovalDecisionRequest) => void;
}

/** The last look before a decision is sent: one dialog approves, the other asks for a reason. */
export function DecisionDialogs({ asked, left, onConfirm, ...dismissal }: DecisionDialogsProps) {
  const words = asked === null ? null : decisionWords(asked.item);
  return (
    <>
      <Modal
        open={asked?.decision === 'approve'}
        title={words?.approveTitle ?? ''}
        description={words?.approveText ?? ''}
        {...dismissal}
      >
        <ModalActions>
          {/* First, so that it takes focus: a held Enter key must not confirm. */}
          <ModalCancel />
          <Button
            onClick={() => {
              onConfirm({ decision: 'approve' });
            }}
          >
            {words?.approveLabel}
          </Button>
        </ModalActions>
      </Modal>
      <ReasonDialog
        open={asked?.decision === 'reject'}
        title={words?.rejectTitle ?? ''}
        description={words?.rejectText ?? ''}
        confirmLabel={words?.rejectLabel ?? ''}
        ended={left ? 'This request is no longer waiting for a decision.' : null}
        endedTone="progress"
        onConfirm={(reason) => {
          onConfirm({ decision: 'reject', reason });
        }}
        {...dismissal}
      />
    </>
  );
}
