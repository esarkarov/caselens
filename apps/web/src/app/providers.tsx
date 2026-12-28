'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { ApiContractError } from '@/shared/api-client/contract-error';
import { tooManyRequestsWait } from '@/shared/api-client/too-many-requests';
import { isUnauthenticated } from '@/shared/api-client/unauthenticated';
import { ThemeProvider } from '@/shared/ui/theme-provider';
import type { ExplicitTheme } from '@/shared/utils/theme';

const MAX_RETRIES = 1;

/**
 * A `429` is not retried: the screen names the wait, and an early retry would only be refused. A
 * `401` is not either: the session has ended, and the page clears at once.
 */
export function shouldRetry(failureCount: number, error: Error): boolean {
  return (
    failureCount < MAX_RETRIES &&
    !(error instanceof ApiContractError) &&
    tooManyRequestsWait(error) === null &&
    !isUnauthenticated(error)
  );
}

export function Providers({
  theme,
  children,
}: Readonly<{ theme: ExplicitTheme | null; children: ReactNode }>) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: shouldRetry } },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider initial={theme}>{children}</ThemeProvider>
    </QueryClientProvider>
  );
}
