import type { NoticeTone } from '@/shared/models/tone';
import { titleAndDetail } from '@/shared/utils/title-and-detail';

import type { DecisionInFlight } from '../models/decision-in-flight';
import type { DecisionNotice } from '../models/decision-notice';
import type { DecisionOutcome } from '../models/decision-outcome';
import { isOutcomeUnknown } from './outcome-rules';
import { describeDecision } from './outcome-words';

interface DecisionMessage {
  readonly id: number;
  readonly tone: NoticeTone;
  readonly text: string;
  /** While sending: the likely answer without its first line, so that the answer moves nothing. */
  readonly roomFor: string | undefined;
}

/** That somebody else was faster is information: nothing went wrong. */
export function toneOfDecision(outcome: DecisionOutcome): NoticeTone {
  if (outcome.kind === 'sending') return 'sending';
  if (outcome.kind === 'executed') return 'success';
  if (isOutcomeUnknown(outcome)) return 'warning';
  return outcome.kind === 'executing' ||
    outcome.kind === 'rejected' ||
    outcome.kind === 'already_decided'
    ? 'progress'
    : 'problem';
}

/** What the page announces for a decision: its outcome and the request it was for. */
export function createDecisionMessage(
  { id, outcome, approvalRequest }: DecisionNotice,
  sending: DecisionInFlight | null,
): DecisionMessage {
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
