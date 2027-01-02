'use client';

import { RequestSkeleton } from './request-skeleton';

/** What stands in the place of the count and of the requests until they are there. */
export const RequestsLoading = ({ waiting }: Readonly<{ waiting: boolean }>) => (
  <>
    <p role="status" className="seen-after-a-moment text-body text-ink2">
      Loading requests…
    </p>
    <RequestSkeleton waiting={waiting} />
  </>
);
