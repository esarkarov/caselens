'use client';

import { ROLES, type CurrencyCode } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRef } from 'react';

import { policiesQuery } from '@/entities/policy';
import { ApiError, isFinalAnswer } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { formatMinor } from '@/shared/utils/money';

import { PartHeading } from './part-heading';
import { LimitsSkeleton } from './workspace-skeleton';

/** An administrator approves nothing, so most policies have a limit for the others. */
const NAMES = ROLES.filter((role) => role !== 'admin').map((role) => ROLE_LABELS[role]);

const isRefused = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

/**
 * The active policy's limits, as facts only: which role an action needs comes from the server with
 * the action. A role that may not read policies sees nothing here, and no error.
 */
export function RefundLimits({ currency }: Readonly<{ currency: CurrencyCode | null }>) {
  const { data, error, isFetching, refetch } = useQuery(policiesQuery());
  const place = useRef<HTMLDivElement>(null);
  if (isRefused(error)) return null;
  const problem = (kept: boolean) =>
    error === null ? null : (
      <RequestProblem
        error={error}
        retry={{
          missing: kept
            ? 'The refund limits could not be refreshed, so they may be out of date.'
            : 'The refund limits could not be loaded.',
          // A second fast click joins the request of the first.
          onRetry: isFinalAnswer(error) ? undefined : () => void refetch({ cancelRefetch: false }),
          kept,
          retrying: isFetching,
          focusAfter: place,
        }}
      />
    );
  if (data === undefined) {
    return (
      <div ref={place} tabIndex={-1} className={FOCUS_RING}>
        <PartHeading>Refund limits</PartHeading>
        {problem(false) ?? <LimitsSkeleton names={NAMES} />}
      </div>
    );
  }
  const policy = data.items.find(({ status }) => status === 'active');
  if (policy === undefined) return null;
  const limits = policy.limits.refundApprovalLimitMinor;

  return (
    <div ref={place} tabIndex={-1} className={FOCUS_RING}>
      <PartHeading>Refund limits, policy v{policy.version}</PartHeading>
      {problem(true)}
      <dl className="flex flex-col gap-1">
        {ROLES.filter((role) => limits[role] > 0).map((role) => (
          <div key={role} className="flex flex-wrap justify-between gap-x-3">
            <dt className="text-ink2">{ROLE_LABELS[role]}</dt>
            <dd className="font-semibold">{formatMinor(limits[role], currency)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1.5 text-label text-ink2">
        Per order in total, with earlier refunds counted.
        {currency === null ? ' In the currency of the order.' : null}
      </p>
    </div>
  );
}
