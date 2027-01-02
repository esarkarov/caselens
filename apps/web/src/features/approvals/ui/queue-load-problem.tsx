'use client';

import type { RefObject } from 'react';

import { isFinalAnswer } from '@/shared/api-client';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { LoadProblem } from '../models/load-problem';

export interface QueueLoadProblemProps {
  /** Every first read that failed. The first one is explained. */
  readonly problems: readonly [LoadProblem, ...LoadProblem[]];
  /** Takes the focus of "Try again" when it leaves the page. */
  readonly panelRef: RefObject<HTMLElement | null>;
}

/** Why no request can be listed, with one "Try again" for all that failed. */
export function QueueLoadProblem({ problems, panelRef }: QueueLoadProblemProps) {
  const [{ error }] = problems;
  return (
    <RequestProblem
      error={error}
      {...(isFinalAnswer(error)
        ? {}
        : {
            retry: {
              missing: 'The requests could not be loaded.',
              onRetry: () => {
                for (const { onRetry } of problems) onRetry();
              },
              focusAfter: panelRef,
            },
          })}
    />
  );
}
