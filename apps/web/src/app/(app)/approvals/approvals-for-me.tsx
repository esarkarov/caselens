'use client';

import { ApprovalQueue } from '@/features/approvals';
import { useMe } from '@/features/navigation';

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
