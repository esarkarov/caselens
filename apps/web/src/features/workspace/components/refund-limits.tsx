'use client';

import type { CurrencyCode, Role } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';

import { policiesQuery } from '@/entities/policy';
import { ApiError } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { formatMinor } from '@/shared/utils/money';

import { PartHeading } from './part-heading';

const ROLES: readonly Role[] = ['tier1', 'tier2', 'manager', 'admin'];

const isRefused = (error: unknown): boolean => error instanceof ApiError && error.status === 403;

/**
 * The active policy's limits, as facts only: which role an action needs comes from the server with
 * the action. A role that may not read policies sees nothing here, and no error.
 */
export function RefundLimits({ currency }: Readonly<{ currency: CurrencyCode | null }>) {
  const { data, error } = useQuery(policiesQuery());
  if (isRefused(error)) return null;
  if (data === undefined) {
    return error === null ? null : (
      <>
        <PartHeading>Refund limits</PartHeading>
        <p className="text-ink2">This could not be loaded.</p>
      </>
    );
  }
  const policy = data.items.find(({ status }) => status === 'active');
  if (policy === undefined) return null;
  const limits = policy.limits.refundApprovalLimitMinor;

  return (
    <>
      <PartHeading>Refund limits, policy v{policy.version}</PartHeading>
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
    </>
  );
}
