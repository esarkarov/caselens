import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useRef, useState } from 'react';

import { approvalKeys, decideApproval, readCase, readSessionActions } from '../api/approvals';
import { refusedOutcome } from '../api/decision-error';
import type { DecisionOutcome } from '../models/decision-outcome';
import { conflictOutcome, recordedOutcome, settlesRequest } from '../utils/explain-decision';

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

async function outcomeOf(
  item: ApprovalItem,
  approvalId: string,
  request: ApprovalDecisionRequest,
): Promise<DecisionOutcome> {
  try {
    return recordedOutcome((await decideApproval(approvalId, request)).action);
  } catch (error) {
    const refused = refusedOutcome(error);
    if (refused !== 'conflict') return refused;
    try {
      const [fresh, found] = await Promise.all([
        readSessionActions(item.action.sessionId),
        readCase(item.caseId),
      ]);
      return conflictOutcome(item, fresh, found, Date.now());
    } catch {
      return { kind: 'not_decidable' };
    }
  }
}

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
      announce({ kind: 'sending' });
      const outcome = await outcomeOf(item, approvalId, request);
      if (settlesRequest(outcome)) setSettled((known) => new Set(known).add(approvalId));
      announce(outcome);
      await client.invalidateQueries({ queryKey: approvalKeys.all() });
      busy.current = false;
      setSending(null);
    },
    [client],
  );

  return { notice, sending, settled, decide };
}
