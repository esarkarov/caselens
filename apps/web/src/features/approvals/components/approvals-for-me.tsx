'use client';

import { useMe } from '@/entities/person';

import { ApprovalQueue } from './approval-queue';

/** Gives the queue the signed-in person. */
export function ApprovalsForMe() {
  const me = useMe();
  return (
    <ApprovalQueue
      person={me.data?.principal}
      personProblem={me.error ? { error: me.error, onRetry: () => void me.refetch() } : null}
    />
  );
}
