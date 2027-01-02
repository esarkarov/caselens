import type { ApprovalDecisionRequest } from '@caselens/contracts';
import { useRef, useState } from 'react';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionOutcome } from '../models/decision';
import type { DecisionInFlight, DecisionNotice } from '../models/queue';
import { isOutcomeFinal } from '../utils/decision';
import { useSubmitDecisionMutation, type DecisionSubmission } from './use-submit-decision-mutation';

export function useApprovalDecision() {
  const isBusy = useRef(false);
  const [notice, setNotice] = useState<DecisionNotice | null>(null);
  const [decisionInFlight, setDecisionInFlight] = useState<DecisionInFlight | null>(null);
  const [answeredRequestIds, setAnsweredRequestIds] = useState<ReadonlySet<string>>(new Set());
  const { mutateAsync, reset } = useSubmitDecisionMutation({
    onSuccess: handleOutcome,
    onError: (_error, submission) => {
      announce({ kind: 'unexpected' }, submission);
    },
  });

  function announce(outcome: DecisionOutcome, { approvalRequest, decision }: DecisionSubmission) {
    const typedReason = decision.decision === 'reject' ? decision.reason : null;
    setNotice((previous) => ({
      id: (previous?.id ?? 0) + 1,
      outcome,
      approvalRequest,
      typedReason,
    }));
  }

  function handleOutcome(outcome: DecisionOutcome, submission: DecisionSubmission) {
    if (isOutcomeFinal(outcome)) {
      setAnsweredRequestIds((known) => new Set(known).add(submission.approvalRequest.id));
    }
    announce(outcome, submission);
  }

  async function decide(approvalRequest: ApprovalRequest, decision: ApprovalDecisionRequest) {
    if (isBusy.current) return;
    isBusy.current = true;

    const submission = { approvalRequest, decision };
    setDecisionInFlight({ requestId: approvalRequest.id, kind: decision.decision });
    announce({ kind: 'sending' }, submission);
    try {
      await mutateAsync(submission);
    } finally {
      reset();
      isBusy.current = false;
      setDecisionInFlight(null);
    }
  }

  return { notice, decisionInFlight, answeredRequestIds, decide };
}
