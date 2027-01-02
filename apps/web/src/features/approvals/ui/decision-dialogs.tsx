'use client';

import type { ApprovalDecisionRequest } from '@caselens/contracts';

import { Button } from '@/shared/ui/button';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';
import { ReasonDialog } from '@/shared/ui/reason-dialog';

import type { UnconfirmedDecision } from '../models/queue';
import { describeDecisionControls } from '../utils/decision';

interface DecisionDialogsProps {
  unconfirmedDecision: UnconfirmedDecision | null;
  hasLeftQueue: boolean;
  onConfirm: (decision: ApprovalDecisionRequest) => void;
  onDismiss: () => void;
  focusAfterDismiss: (opener: HTMLElement | null) => void;
}

export function DecisionDialogs({
  unconfirmedDecision,
  hasLeftQueue,
  onConfirm,
  onDismiss,
  focusAfterDismiss,
}: Readonly<DecisionDialogsProps>) {
  const words =
    unconfirmedDecision === null
      ? null
      : describeDecisionControls(unconfirmedDecision.approvalRequest);

  function handleApprove() {
    onConfirm({ decision: 'approve' });
  }

  function handleReject(reason: string) {
    onConfirm({ decision: 'reject', reason });
  }

  return (
    <>
      <Modal
        open={unconfirmedDecision?.kind === 'approve'}
        title={words?.approveTitle ?? ''}
        description={words?.approveText ?? ''}
        onDismiss={onDismiss}
        focusAfterDismiss={focusAfterDismiss}
      >
        <ModalActions>
          <ModalCancel />
          <Button onClick={handleApprove}>{words?.approveLabel}</Button>
        </ModalActions>
      </Modal>
      <ReasonDialog
        open={unconfirmedDecision?.kind === 'reject'}
        title={words?.rejectTitle ?? ''}
        description={words?.rejectText ?? ''}
        confirmLabel={words?.rejectLabel ?? ''}
        ended={hasLeftQueue ? 'This request is no longer waiting for a decision.' : null}
        endedTone="progress"
        onConfirm={handleReject}
        onDismiss={onDismiss}
        focusAfterDismiss={focusAfterDismiss}
      />
    </>
  );
}
