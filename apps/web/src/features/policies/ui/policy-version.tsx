'use client';

import { CaseType, ROLES, type PolicyClause, type PolicyVersionSummary } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import { useId, useRef } from 'react';

import { policyVersionQuery } from '@/entities/policy';
import { isFinalAnswer, keepsContent } from '@/shared/api-client';
import { CASE_TYPE_WORDS } from '@/shared/constants/case-words';
import { ROLE_LABELS } from '@/shared/constants/role-labels';
import { cn } from '@/shared/ui/cn';
import { EmptyState } from '@/shared/ui/empty-state';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';
import { unbroken } from '@/shared/ui/unbroken';
import { formatMinor } from '@/shared/utils/money';

import { ClausesSkeleton } from './policy-skeleton';

function RefundLimits({ version }: Readonly<{ version: PolicyVersionSummary }>) {
  const limits = version.limits.refundApprovalLimitMinor;
  return (
    <section className="flex max-w-md flex-col gap-2">
      <h3 className="text-passage-heading">Refund limits</h3>
      <table
        aria-label={`Refund limits, version ${String(version.version)}`}
        className={cn(TABLE, 'border-t border-line')}
      >
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            <th scope="col" className="py-2 pr-4">
              Role
            </th>
            <th scope="col" className="py-2 text-right">
              May approve up to
            </th>
          </tr>
        </thead>
        <tbody>
          {ROLES.map((role) => (
            <tr key={role} className={TABLE_ROW}>
              <th scope="row" className={cn(TABLE_CELL, 'font-normal')}>
                {ROLE_LABELS[role]}
              </th>
              <td className="py-2 text-right font-semibold">
                {limits[role] === 0 ? 'None' : formatMinor(limits[role], null)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-label text-ink2">
        Per order in total, with earlier refunds counted. In the currency of the order.
      </p>
    </section>
  );
}

/** A type this version of the web does not know is shown in plain words, not left out. */
function typeWords(value: string): string {
  const known = CaseType.safeParse(value);
  return known.success ? CASE_TYPE_WORDS[known.data] : value.replaceAll('_', ' ');
}

const Clause = ({ clause }: Readonly<{ clause: PolicyClause }>) => (
  <li className="flex flex-col gap-1 border-l-5 border-double border-ink2 pl-3.5">
    <p className="font-mono text-side-pane wrap-anywhere text-ink2">{clause.clauseKey}</p>
    <h4 className="text-passage-heading wrap-anywhere">{unbroken(clause.title)}</h4>
    <p className="max-w-prose wrap-anywhere whitespace-pre-wrap">{unbroken(clause.text)}</p>
    {clause.appliesTo.length === 0 ? null : (
      <p className="text-label wrap-anywhere text-ink2">
        Applies to: {clause.appliesTo.map(typeWords).join(', ')}
      </p>
    )}
  </li>
);

function ClauseList({ clauses }: Readonly<{ clauses: readonly PolicyClause[] }>) {
  const labelId = useId();
  if (clauses.length === 0) {
    return (
      <EmptyState icon={Inbox} detail="The clauses of a version appear here.">
        This version has no clauses.
      </EmptyState>
    );
  }
  return (
    <div role="group" aria-labelledby={labelId} className="flex flex-col gap-2">
      <p id={labelId} className="text-label font-semibold text-ink2">
        Policy
      </p>
      <ul className="flex flex-col gap-7">
        {clauses.map((clause) => (
          <Clause key={clause.id} clause={clause} />
        ))}
      </ul>
    </div>
  );
}

function Clauses({ versionId }: Readonly<{ versionId: string }>) {
  const detail = useQuery(policyVersionQuery(versionId));
  const heading = useRef<HTMLHeadingElement>(null);
  const place = useRef<HTMLDivElement>(null);

  // "Try again" leaves the page with the failed read: `place` holds the focus until there is a result.
  const tryAgain = async () => {
    place.current?.focus();
    // A second fast click joins the request of the first.
    const { isError } = await detail.refetch({ cancelRefetch: false });
    if (!isError && document.activeElement === place.current) heading.current?.focus();
  };

  return (
    <section className="flex flex-col gap-3">
      <h3 ref={heading} tabIndex={-1} className={`text-passage-heading ${FOCUS_RING_ANY}`}>
        Clauses
      </h3>
      <div ref={place} tabIndex={-1} className={FOCUS_RING}>
        {detail.data && keepsContent(detail.error) ? (
          <>
            {detail.error ? (
              <div className="pb-4">
                <RequestProblem
                  error={detail.error}
                  retry={{
                    missing: 'The clauses could not be refreshed, so they may be out of date.',
                    onRetry: () => void detail.refetch({ cancelRefetch: false }),
                    kept: true,
                    retrying: detail.isFetching,
                    focusAfter: place,
                  }}
                />
              </div>
            ) : null}
            <ClauseList clauses={detail.data.clauses} />
          </>
        ) : detail.error ? (
          <RequestProblem
            error={detail.error}
            {...(isFinalAnswer(detail.error)
              ? {}
              : {
                  retry: {
                    missing: 'The clauses could not be loaded.',
                    onRetry: () => void tryAgain(),
                  },
                })}
          />
        ) : (
          <>
            <p role="status" className="sr-only">
              Loading clauses…
            </p>
            <ClausesSkeleton />
          </>
        )}
      </div>
    </section>
  );
}

/** One version's limits and clauses, exactly as the server holds them. */
export const PolicyVersionBody = ({ version }: Readonly<{ version: PolicyVersionSummary }>) => (
  <div className="flex flex-col gap-8">
    <RefundLimits version={version} />
    <Clauses versionId={version.id} />
  </div>
);
