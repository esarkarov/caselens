'use client';

import { useMe } from '@/entities/person';
import { ApprovalQueue } from '@/features/approvals';

/** Joins the two features here, because navigation already reads the waiting count of approvals. */
export function ApprovalsForMe() {
  const me = useMe();
  return (
    <ApprovalQueue
      person={me.data?.principal}
      personProblem={me.error ? { error: me.error, onRetry: () => void me.refetch() } : null}
    />
  );
}
