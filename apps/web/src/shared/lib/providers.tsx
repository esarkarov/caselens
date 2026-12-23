'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { ApiContractError } from '@/shared/api-client/contract-error';
import { tooManyRequestsWait } from '@/shared/api-client/too-many-requests';

const MAX_RETRIES = 1;

/** A `429` is not retried: the screen names the wait, and an early retry would only be refused. */
export function shouldRetry(failureCount: number, error: Error): boolean {
  return (
    failureCount < MAX_RETRIES &&
    !(error instanceof ApiContractError) &&
    tooManyRequestsWait(error) === null
  );
}

export function Providers({ children }: Readonly<{ children: ReactNode }>) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: shouldRetry } },
      }),
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
