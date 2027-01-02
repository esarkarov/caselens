'use client';

import { RequestSkeleton } from './request-skeleton';

interface RequestsLoadingProps {
  isWaitingTab: boolean;
}

export function RequestsLoading({ isWaitingTab }: Readonly<RequestsLoadingProps>) {
  return (
    <>
      <p role="status" className="seen-after-a-moment text-body text-ink2">
        Loading requests…
      </p>
      <RequestSkeleton isWaiting={isWaitingTab} />
    </>
  );
}
