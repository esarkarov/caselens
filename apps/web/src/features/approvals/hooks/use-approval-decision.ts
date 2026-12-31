import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { approvalKeys, decideApproval, readCase, readSessionActions } from '../api/approvals';
import { refusedOutcome } from '../api/decision-error';
import { sendDecision, type SendDecisionPorts } from '../api/send-decision';
import type { DecisionOutcome } from '../models/decision-outcome';
import { settlesRequest } from '../utils/explain-decision';

export interface DecisionNotice {
  /** Grows with every notice, so the same outcome twice is still announced. */
  readonly id: number;
  readonly outcome: DecisionOutcome;
  readonly item: ApprovalItem;
  /** The reason typed for a rejection, kept here only until the next decision. */
  readonly typedReason: string | null;
}

/** The decision on its way; until its answer and the fresh queue are there, no other is sent. */
export interface SentDecision {
  readonly approvalId: string;
  readonly decision: ApprovalDecisionRequest['decision'];
}

const PORTS: SendDecisionPorts = {
  decide: decideApproval,
  readActions: readSessionActions,
  readCase,
  refusedOutcome,
  now: () => Date.now(),
};

/** Sends one decision at a time and says what the server answered; then the queue is read again. */
export function useApprovalDecision() {
  const client = useQueryClient();
  const [notice, setNotice] = useState<DecisionNotice | null>(null);
  const [sending, setSending] = useState<SentDecision | null>(null);
  const [settled, setSettled] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(false);

  const decide = useCallback(
    async (item: ApprovalItem, approvalId: string, request: ApprovalDecisionRequest) => {
      if (busy.current) return;
      busy.current = true;
      setSending({ approvalId, decision: request.decision });
      const typedReason = request.decision === 'reject' ? request.reason : null;
      const announce = (outcome: DecisionOutcome) => {
        setNotice((previous) => ({ id: (previous?.id ?? 0) + 1, outcome, item, typedReason }));
      };
      const readAgain = () => client.invalidateQueries({ queryKey: approvalKeys.all() });
      announce({ kind: 'sending' });
      try {
        let outcome: DecisionOutcome;
        try {
          outcome = await sendDecision(PORTS, item, approvalId, request);
        } catch (error) {
          announce({ kind: 'result_not_known' });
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
