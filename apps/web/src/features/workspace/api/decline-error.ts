import type { ActionRef, Interaction, SessionActionsResponse } from '@caselens/contracts';

import { ApiError } from '@/shared/api-client';

import { errorOutcome } from './command-error';
import type { Outcome } from '../models/command-outcome';
import { again, conflictProblem, final, type DeclineProblem } from '../utils/decline-problem';
import { describeOutcome } from '../utils/explain-command';

/** `fresh` is the session read after the failure, or null when that failed too. */
export function declineProblem(
  error: unknown,
  interaction: Interaction,
  offer: ActionRef,
  fresh: SessionActionsResponse | null,
): DeclineProblem {
  const outcome: Outcome | 'conflict' = errorOutcome(error, 'action');
  if (outcome === 'conflict') return conflictProblem(interaction, offer, fresh);
  const { kind } = outcome;
  if (kind === 'gone') {
    return final(
      'The server did not find this proposal, or it cannot store a rejection yet. Reload the page to see the case as it is now.',
    );
  }
  if (kind === 'rate_limited') return again(describeOutcome(outcome, null));
  const unanswered = kind === 'unreached' || kind === 'result_not_known' || kind === 'server_error';
  // An answer below 500 is a refusal, so nothing was stored.
  if (kind === 'changed' || (unanswered && error instanceof ApiError && error.status < 500)) {
    return final('The server did not accept this rejection.');
  }
  if (!unanswered) return final(describeOutcome(outcome, null));
  return {
    words:
      'The answer of the server did not arrive, so it is not known whether the rejection was stored. You can send the same rejection again.',
    final: false,
    unknown: true,
  };
}
