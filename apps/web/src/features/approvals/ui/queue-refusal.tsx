'use client';

import { ApiError } from '@/shared/api-client';
import { RequestProblem } from '@/shared/ui/request-problem';

import type { DecisionNotice } from '../models/decision-notice';
import { TypedReason } from './typed-reason';

export interface QueueRefusalProps {
  /** The `401` or `403` that the queue was answered with. */
  readonly error: unknown;
  readonly notice: DecisionNotice | null;
}

/** The page for a role the queue is not for, or for a person who is signed out. */
export function QueueRefusal({ error, notice }: QueueRefusalProps) {
  return (
    <div className="flex flex-col gap-5">
      {/* The height of the tabs, as in `approvals-loading.tsx`, so that every message stands alike. */}
      <div aria-hidden="true" className="h-11.25" />
      <RequestProblem
        error={error}
        words={{
          403: {
            title: 'Approvals are not available for your role.',
            detail: 'Tier 2 agents and managers decide them.',
          },
        }}
      />
      {/* Not after a `401`: the session has ended, and the reason is private. */}
      {error instanceof ApiError && error.status === 403 ? <TypedReason notice={notice} /> : null}
    </div>
  );
}
