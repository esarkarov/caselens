import type { ApprovalStatus } from '@caselens/contracts';
import { useState } from 'react';

import type { LoadProblem, QueueReading } from '../models/queue';
import { useApprovalsQuery } from './use-approvals-query';

type ReadFailure = Readonly<{
  status: ApprovalStatus;
  error: Error;
  failureCount: number;
  isTriedAgain: boolean;
}>;

export function useApprovalsQueue(status: ApprovalStatus): QueueReading {
  const query = useApprovalsQuery(status, { isPolling: true });
  const { data: approvalsPage, error, errorUpdateCount: failureCount } = query;
  const [lastFailure, setLastFailure] = useState<ReadFailure | null>(null);

  const failureOfTab = lastFailure?.status === status ? lastFailure : null;
  const isNewFailure = error !== null && failureOfTab?.failureCount !== failureCount;
  if (isNewFailure) {
    setLastFailure({ status, error, failureCount, isTriedAgain: false });
  } else if (lastFailure !== null && failureOfTab === null) {
    setLastFailure(null);
  }

  const isTriedAgain = failureOfTab?.isTriedAgain === true;
  const isFailureKept = approvalsPage === undefined && !isTriedAgain;
  const keptError = isFailureKept ? (failureOfTab?.error ?? null) : null;
  const shownError = error ?? keptError;

  function handleRetry() {
    setLastFailure((failure) => failure && { ...failure, isTriedAgain: true });
    void query.refetch({ cancelRefetch: false });
  }

  const problem: LoadProblem | null =
    shownError === null
      ? null
      : {
          error: shownError,
          onRetry: handleRetry,
          isRetrying: error !== null && isTriedAgain && query.isFetching,
        };

  return {
    approvalsPage,
    problem,
    readAt: Math.max(query.dataUpdatedAt, query.errorUpdatedAt),
  };
}
