'use client';

import { useSignedInPersonQuery } from '@/entities/person';

import { ApprovalQueue } from './approval-queue';

export function SignedInApprovalQueue() {
  const { data, error, refetch } = useSignedInPersonQuery();

  function handleRetry() {
    void refetch({ cancelRefetch: false });
  }

  return (
    <ApprovalQueue
      person={data?.principal}
      personProblem={error === null ? null : { error, onRetry: handleRetry }}
    />
  );
}
