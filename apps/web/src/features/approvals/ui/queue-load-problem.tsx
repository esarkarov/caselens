'use client';

import type { RefObject } from 'react';

import { isFinalAnswer } from '@/shared/api-client';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { LoadProblem } from '../models/queue';

interface QueueLoadProblemProps {
  problems: readonly [LoadProblem, ...LoadProblem[]];
  panelRef: RefObject<HTMLElement | null>;
}

export function QueueLoadProblem({ problems, panelRef }: Readonly<QueueLoadProblemProps>) {
  const [{ error }] = problems;

  function handleRetry() {
    for (const { onRetry } of problems) onRetry();
  }

  if (isFinalAnswer(error)) return <RequestProblem error={error} />;
  return (
    <RequestProblem
      error={error}
      retry={{
        missing: 'The requests could not be loaded.',
        onRetry: handleRetry,
        focusAfter: panelRef,
      }}
    />
  );
}
