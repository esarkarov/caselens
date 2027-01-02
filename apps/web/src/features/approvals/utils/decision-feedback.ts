import type { NoticeTone } from '@/shared/models/tone';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import type { DecisionInFlight } from '../models/decision-in-flight';
import type { DecisionNotice } from '../models/decision-notice';
import type { DecisionOutcome } from '../models/decision-outcome';
import { describeDecision, toneOfDecision } from './explain-decision';

export interface DecisionFeedback {
  readonly id: number;
  readonly tone: NoticeTone;
  readonly text: string;
  /** While sending: the likely answer without its first line, so that the answer moves nothing. */
  readonly roomFor: string | undefined;
}

/** What the page announces for a decision: its outcome and the request it was for. */
export function createDecisionFeedback(
  { id, outcome, approvalRequest }: DecisionNotice,
  sending: DecisionInFlight | null,
): DecisionFeedback {
  const textOf = (described: DecisionOutcome) =>
    [describeDecision(described), approvalRequest.action.summary].filter(Boolean).join(' ');
  const likelyAnswer: DecisionOutcome = {
    kind: sending?.decision === 'reject' ? 'rejected' : 'executed',
  };
  return {
    id,
    tone: toneOfDecision(outcome),
    text: textOf(outcome),
    roomFor: outcome.kind === 'sending' ? titleAndDetail(textOf(likelyAnswer)).detail : undefined,
  };
}
