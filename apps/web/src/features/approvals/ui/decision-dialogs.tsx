'use client';

import type { ApprovalDecisionRequest } from '@caselens/contracts';

import { Button } from '@/shared/ui/button';
import { Modal, ModalActions, ModalCancel, type ModalProps } from '@/shared/ui/modal';
import { ReasonDialog } from '@/shared/ui/reason-dialog';

import type { UnconfirmedDecision } from '../models/unconfirmed-decision';
import { describeDecisionControls } from '../utils/decision-control-words';

interface DecisionDialogsProps extends Pick<ModalProps, 'onDismiss' | 'focusAfterDismiss'> {
  /** The decision to confirm, or null while both dialogs are closed. */
  readonly unconfirmedDecision: UnconfirmedDecision | null;
  /** The request was decided elsewhere or expired while the reason is being typed. */
  readonly hasLeftQueue: boolean;
  readonly onConfirm: (decisionRequest: ApprovalDecisionRequest) => void;
}

/** The last look before a decision is sent: one dialog approves, the other asks for a reason. */
export function DecisionDialogs({
  unconfirmedDecision,
  hasLeftQueue,
  onConfirm,
  ...dismissal
}: DecisionDialogsProps) {
  const words =
    unconfirmedDecision === null
      ? null
      : describeDecisionControls(unconfirmedDecision.approvalRequest);
  return (
    <>
      <Modal
        open={unconfirmedDecision?.decision === 'approve'}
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
        open={unconfirmedDecision?.decision === 'reject'}
        title={words?.rejectTitle ?? ''}
        description={words?.rejectText ?? ''}
        confirmLabel={words?.rejectLabel ?? ''}
        ended={hasLeftQueue ? 'This request is no longer waiting for a decision.' : null}
        endedTone="progress"
        onConfirm={(reason) => {
          onConfirm({ decision: 'reject', reason });
        }}
        {...dismissal}
      />
    </>
  );
}
