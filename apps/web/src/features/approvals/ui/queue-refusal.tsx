'use client';

import { RequestProblem } from '@/shared/ui/request-problem';

import type { DecisionNotice } from '../models/queue';
import { isRoleRefused } from '../utils/queue';
import { TypedReason } from './typed-reason';

const REFUSAL_WORDS = {
  403: {
    title: 'Approvals are not available for your role.',
    detail: 'Tier 2 agents and managers decide them.',
  },
};

interface QueueRefusalProps {
  error: unknown;
  notice: DecisionNotice | null;
}

export function QueueRefusal({ error, notice }: Readonly<QueueRefusalProps>) {
  return (
    <div className="flex flex-col gap-5">
      <div aria-hidden="true" className="h-11.25" />
      <RequestProblem error={error} words={REFUSAL_WORDS} />
      {isRoleRefused(error) ? <TypedReason notice={notice} /> : null}
    </div>
  );
}
