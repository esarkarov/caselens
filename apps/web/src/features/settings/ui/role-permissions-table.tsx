'use client';

import { ROLES, type Role, type RoleLimits } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef } from 'react';

import { policiesQuery } from '@/entities/policy';
import { isFinalAnswer } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';
import { formatMinor } from '@/shared/utils/money';

import { ACCESS_WORDS, ROLE_PERMISSIONS, type Permission } from '../constants/role-permissions';

/** `null`: no policy is active, and then the server lets nobody refund. */
type Limits = RoleLimits | null | undefined;

function accessWords({ access }: Permission, role: Role, limits: Limits): string {
  const allowed = access[role];
  if (allowed !== 'up_to_limit') return ACCESS_WORDS[allowed];
  if (limits === undefined) return 'Up to their limit';
  const limit = limits?.[role] ?? 0;
  return limit === 0 ? 'Nothing' : `Up to ${formatMinor(limit, null)}`;
}

const PermissionTable = ({ limits }: Readonly<{ limits: Limits }>) => (
  <table aria-label="What each role can do" className={TABLE}>
    <thead>
      <tr className={TABLE_HEAD_ROW}>
        <th scope="col" className={TABLE_CELL}>
          May
        </th>
        {ROLES.map((role) => (
          <th key={role} scope="col" className={TABLE_CELL}>
            {ROLE_LABELS[role]}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {ROLE_PERMISSIONS.map((permission) => (
        <tr key={permission.id} className={TABLE_ROW}>
          <th scope="row" className={`${TABLE_CELL} font-semibold`}>
            {permission.words}
          </th>
          {ROLES.map((role) => (
            <td key={role} className={TABLE_CELL}>
              {accessWords(permission, role, limits)}
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

function RoleCard({ role, limits }: Readonly<{ role: Role; limits: Limits }>) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="flex flex-col gap-2 border-t-2 border-ink pt-3 text-body"
    >
      <h3 id={id} className="text-passage-heading">
        {ROLE_LABELS[role]}
      </h3>
      <dl className="flex flex-col gap-2">
        {ROLE_PERMISSIONS.map((permission) => (
          <div key={permission.id}>
            <dt className="text-ink2">{permission.words}</dt>
            <dd className="font-semibold">{accessWords(permission, role, limits)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** What each role may do. The server decides; the refund limits come from the active policy. */
export function RolePermissionsTable() {
  const policies = useQuery(policiesQuery());
  const wide = useMinWidth('760px');
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const active = policies.data?.items.find(({ status }) => status === 'active');
  const limits: Limits = policies.data
    ? (active?.limits.refundApprovalLimitMinor ?? null)
    : undefined;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2
        id={headingId}
        ref={heading}
        tabIndex={-1}
        className={`text-view-heading ${FOCUS_RING_ANY}`}
      >
        What each role can do
      </h2>
      <p className="text-body text-ink2">
        Refund limits are those of the active policy, per order in total, with earlier refunds
        counted. In the currency of the order. A refund above a limit needs approval by someone
        whose limit covers it, and nobody approves their own request.
      </p>
      {policies.error ? (
        <RequestProblem
          error={policies.error}
          {...(isFinalAnswer(policies.error)
            ? {}
            : {
                retry: {
                  missing: policies.data
                    ? 'The amounts could not be refreshed, so they may be out of date.'
                    : 'The amounts could not be loaded.',
                  // A second fast click joins the request of the first.
                  onRetry: () => void policies.refetch({ cancelRefetch: false }),
                  kept: policies.data !== undefined,
                  retrying: policies.isFetching,
                  focusAfter: heading,
                },
              })}
        />
      ) : null}
      {wide ? (
        <PermissionTable limits={limits} />
      ) : (
        ROLES.map((role) => <RoleCard key={role} role={role} limits={limits} />)
      )}
    </section>
  );
}
