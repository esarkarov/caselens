'use client';

import type { RefObject } from 'react';

import { RequestProblem } from '@/shared/ui/request-problem';

import type { LoadProblem } from '../models/queue';

interface QueueRefreshProblemProps {
  problem: LoadProblem;
  panelRef: RefObject<HTMLElement | null>;
}

export function QueueRefreshProblem({ problem, panelRef }: Readonly<QueueRefreshProblemProps>) {
  return (
    <div className="pb-5">
      <RequestProblem
        error={problem.error}
        retry={{
          missing: 'The queue could not be refreshed, so this list may be out of date.',
          onRetry: problem.onRetry,
          kept: true,
          retrying: problem.isRetrying ?? false,
          focusAfter: panelRef,
        }}
      />
    </div>
  );
}
