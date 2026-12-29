import type { ActionStatus, SessionActionsResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { sessionActionsQuery } from '@/entities/session';

export const POLL_INTERVAL_MS = 5000;
export const OPEN_PROPOSAL_INTERVAL_MS = 15_000;

const IN_PROGRESS: ReadonlySet<ActionStatus> = new Set(['executing', 'pending_approval']);

export const isInProgress = (status: ActionStatus): boolean => IN_PROGRESS.has(status);

/**
 * Polls while a request of the session is executing or waiting for approval, and more slowly while
 * a proposal can still be decided: another person may decide it, and an idle stream is closed.
 */
export function pollInterval(data: SessionActionsResponse | undefined): number | false {
  if (data === undefined) return false;
  if (data.actions.some((action) => isInProgress(action.status))) return POLL_INTERVAL_MS;
  return data.offers.some((offer) => offer.blocked === null) ? OPEN_PROPOSAL_INTERVAL_MS : false;
}

export const useSessionActions = (sessionId: string) =>
  useQuery({
    ...sessionActionsQuery(sessionId),
    refetchInterval: (query) => pollInterval(query.state.data),
  });
