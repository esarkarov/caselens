import type { ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { approvalsQuery, isAccessRefused } from '../api/approvals';
import type { QueueReading } from '../models/queue-reading';

export const POLL_INTERVAL_MS = 10_000;

interface ReadFailure {
  readonly status: ApprovalStatus;
  readonly error: Error;
  /** Which failure of the query this is; a failed poll is the next one. */
  readonly failureCount: number;
  /** A person pressed "Try again", so the page says that it loads. */
  readonly triedAgain: boolean;
}

/**
 * The oldest approvals of one status, read again every 10 seconds while the page is visible.
 *
 * Without an answer, the query forgets its error whenever a poll starts. `problem` stays until an
 * answer comes or a person tries again, so a poll does not announce the same failure once more.
 */
export function useApprovals(status: ApprovalStatus): QueueReading {
  const query = useQuery({
    ...approvalsQuery(status),
    refetchInterval: ({ state }) => (isAccessRefused(state.error) ? false : POLL_INTERVAL_MS),
  });
  const { data, error, errorUpdateCount: failureCount } = query;
  const [lastFailure, setLastFailure] = useState<ReadFailure | null>(null);

  if (
    error !== null &&
    (lastFailure?.status !== status || lastFailure.failureCount !== failureCount)
  ) {
    setLastFailure({ status, error, failureCount, triedAgain: false });
  } else if (lastFailure !== null && lastFailure.status !== status) {
    setLastFailure(null);
  }

  const isFailureKept =
    data === undefined && lastFailure?.status === status && !lastFailure.triedAgain;
  const shownError = error ?? (isFailureKept ? lastFailure.error : null);
  const tryAgain = () => {
    setLastFailure((failure) => failure && { ...failure, triedAgain: true });
    // A second fast click joins the request of the first.
    void query.refetch({ cancelRefetch: false });
  };
  return {
    approvalsPage: data,
    problem:
      shownError === null
        ? null
        : {
            error: shownError,
            onRetry: tryAgain,
            // Only for a person's new try, while the last list stays; a poll never says so.
            retrying: error !== null && lastFailure?.triedAgain === true && query.isFetching,
          },
    readAt: Math.max(query.dataUpdatedAt, query.errorUpdatedAt),
  };
}
