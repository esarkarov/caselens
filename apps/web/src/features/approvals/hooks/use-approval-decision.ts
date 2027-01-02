import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { approvalKeys, decideApproval, readCase, readSessionActions } from '../api/approvals';
import { classifyDecisionError } from '../api/decision-error';
import { sendDecision, type SendDecisionPorts } from '../api/send-decision';
import type { DecisionInFlight } from '../models/decision-in-flight';
import type { DecisionNotice } from '../models/decision-notice';
import type { DecisionOutcome } from '../models/decision-outcome';
import { settlesRequest } from '../utils/outcome-rules';

const PORTS: SendDecisionPorts = {
  decide: decideApproval,
  readActions: readSessionActions,
  readCase,
  refusedOutcome: classifyDecisionError,
  now: () => Date.now(),
};

/** Sends one decision at a time and says what the server answered; then the queue is read again. */
export function useApprovalDecision() {
  const client = useQueryClient();
  const [notice, setNotice] = useState<DecisionNotice | null>(null);
  const [sending, setSending] = useState<DecisionInFlight | null>(null);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(false);

  const decide = useCallback(
    async (
      approvalRequest: ApprovalItem,
      approvalId: string,
      decisionRequest: ApprovalDecisionRequest,
    ) => {
      if (busy.current) return;
      busy.current = true;
      setSending({ approvalId, decision: decisionRequest.decision });
      const typedReason = decisionRequest.decision === 'reject' ? decisionRequest.reason : null;
      const announce = (outcome: DecisionOutcome) => {
        setNotice((previous) => ({
          id: (previous?.id ?? 0) + 1,
          outcome,
          approvalRequest,
          typedReason,
        }));
      };
      const readAgain = () => client.invalidateQueries({ queryKey: approvalKeys.all() });
      announce({ kind: 'sending' });
      try {
        let outcome: DecisionOutcome;
        try {
          outcome = await sendDecision(PORTS, approvalRequest, approvalId, decisionRequest);
        } catch (error) {
          announce({ kind: 'unexpected' });
          await readAgain();
          throw error;
        }
        if (settlesRequest(outcome)) setSettled((known) => new Set(known).add(approvalId));
        announce(outcome);
        await readAgain();
      } finally {
        // Safe after an unexpected error too: the server decides a request only once.
        busy.current = false;
        setSending(null);
      }
    },
    [client],
  );

  return { notice, sending, settled, decide };
}
