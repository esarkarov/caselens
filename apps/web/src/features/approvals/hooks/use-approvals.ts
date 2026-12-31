import type { ApprovalStatus } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { approvalsQuery, isRefused } from '../api/approvals';

export const POLL_INTERVAL_MS = 10_000;

interface Failure {
  readonly status: ApprovalStatus;
  readonly error: Error;
  /** Which failure of the query this is; a failed poll is the next one. */
  readonly count: number;
  /** A person pressed "Try again", so the page says that it loads. */
  readonly triedAgain: boolean;
}

/**
 * The oldest approvals of one status, read again every 10 seconds while the page is visible.
 *
 * Without an answer, the query forgets its error whenever a poll starts. `failure` stays until an
 * answer comes or a person tries again, so a poll does not announce the same failure once more.
 */
export function useApprovals(status: ApprovalStatus) {
  const query = useQuery({
    ...approvalsQuery(status),
    refetchInterval: ({ state }) => (isRefused(state.error) ? false : POLL_INTERVAL_MS),
  });
  const { data, error, errorUpdateCount: count } = query;
  const [last, setLast] = useState<Failure | null>(null);

  if (error !== null && (last?.status !== status || last.count !== count)) {
    setLast({ status, error, count, triedAgain: false });
  } else if (last !== null && last.status !== status) {
    setLast(null);
  }

  const kept = data === undefined && last?.status === status && !last.triedAgain;
  return {
    data,
    failure: error ?? (kept ? last.error : null),
    /** The time of the last answer, failed ones included. */
    readAt: Math.max(query.dataUpdatedAt, query.errorUpdatedAt),
    /** A person's new try, while the last list stays; a poll never says so. */
    tryingAgain: error !== null && last?.triedAgain === true && query.isFetching,
    tryAgain: () => {
      setLast((failure) => failure && { ...failure, triedAgain: true });
      // A second fast click joins the request of the first.
      void query.refetch({ cancelRefetch: false });
    },
  };
}
