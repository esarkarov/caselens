'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { ApiContractError } from '@/shared/api-client/contract-error';

const MAX_RETRIES = 1;

function shouldRetry(failureCount: number, error: Error): boolean {
  return failureCount < MAX_RETRIES && !(error instanceof ApiContractError);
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
