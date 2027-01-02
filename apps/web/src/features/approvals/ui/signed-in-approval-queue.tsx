'use client';

import { useQuery } from '@tanstack/react-query';

import { meQuery } from '@/entities/person';

import { ApprovalQueue } from './approval-queue';

/** Gives the queue the signed-in person. */
export function SignedInApprovalQueue() {
  const me = useQuery(meQuery());
  return (
    <ApprovalQueue
      person={me.data?.principal}
      personProblem={
        me.error
          ? // A second fast click joins the request of the first.
            { error: me.error, onRetry: () => void me.refetch({ cancelRefetch: false }) }
          : null
      }
    />
  );
}
