'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

import { isContractBroken, isRateLimited, isUnauthenticated } from '@/shared/api/error-checks';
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
    !isContractBroken(error) &&
    !isRateLimited(error) &&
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
