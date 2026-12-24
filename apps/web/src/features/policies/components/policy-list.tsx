'use client';

import { ROLES, type PolicyVersionSummary } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { ApiError } from '@/shared/api-client';
import { ROLE_LABELS } from '@/shared/lib/role-labels';
import { formatUtcDateTime } from '@/shared/lib/utc-time';
import { RequestProblem } from '@/shared/ui/request-problem';
import { ScrollRegion } from '@/shared/ui/scroll-region';

import { policiesQuery, policyVersionQuery } from '../queries';

const LIMITS_CAPTION = 'Refund approval limit per role, in minor units';

const minorUnits = (value: number) => value.toLocaleString('en');

const statusWords = (status: PolicyVersionSummary['status']) =>
  status === 'active' ? 'Active' : status === 'draft' ? 'Draft' : 'Retired';

function LimitsTable({ versions }: Readonly<{ versions: readonly PolicyVersionSummary[] }>) {
  return (
    <ScrollRegion label={LIMITS_CAPTION}>
      <table className="w-full border-collapse text-left text-sm">
        <caption className="pb-2 text-left font-semibold">{LIMITS_CAPTION}</caption>
        <thead>
          <tr className="border-b border-slate-400">
            <th scope="col" className="py-2 pr-4">
              Version
            </th>
            <th scope="col" className="py-2 pr-4">
              Status
            </th>
            <th scope="col" className="py-2 pr-4">
              Created (UTC)
            </th>
            {ROLES.map((role) => (
              <th key={role} scope="col" className="py-2 pr-4 text-right">
                {ROLE_LABELS[role]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {versions.map((version) => (
            <tr key={version.id} className="border-b border-slate-200">
              <th scope="row" className="py-2 pr-4 font-normal">
                Version {version.version}
              </th>
              <td className="py-2 pr-4">{statusWords(version.status)}</td>
              <td className="py-2 pr-4">
                <time dateTime={version.createdAt}>{formatUtcDateTime(version.createdAt)}</time>
              </td>
              {ROLES.map((role) => (
                <td key={role} className="py-2 pr-4 text-right">
                  {minorUnits(version.limits.refundApprovalLimitMinor[role])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

function Clauses({ versionId }: Readonly<{ versionId: string }>) {
  const detail = useQuery(policyVersionQuery(versionId));
  if (detail.error) return <RequestProblem error={detail.error} />;
  if (!detail.data) return <p className="text-sm text-slate-700">Loading clauses…</p>;
  if (detail.data.clauses.length === 0) {
    return <p className="text-sm text-slate-700">This version has no clauses.</p>;
  }
  return (
    <ul className="flex flex-col gap-3">
      {detail.data.clauses.map((clause) => (
        <li key={clause.id} className="text-sm">
          <p className="font-medium">
            {clause.clauseKey}: {clause.title}
          </p>
          <p className="whitespace-pre-wrap">{clause.text}</p>
          {clause.appliesTo.length === 0 ? null : (
            <p className="text-slate-700">Applies to: {clause.appliesTo.join(', ')}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function VersionClauses({ version }: Readonly<{ version: PolicyVersionSummary }>) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-semibold">
        Version {version.version} ({statusWords(version.status).toLowerCase()})
      </h2>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => {
          setOpen((value) => !value);
        }}
        className="self-start text-sm font-medium underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      >
        {open ? 'Hide' : 'Show'} the clauses of version {version.version}
      </button>
      <div id={panel} hidden={!open}>
        {open ? <Clauses versionId={version.id} /> : null}
      </div>
    </section>
  );
}

/** The organization's policy versions as the server holds them. Nothing here can change them. */
export function PolicyList() {
  const policies = useQuery(policiesQuery());
  if (policies.error instanceof ApiError && policies.error.status === 403) {
    return (
      <p role="alert" className="text-sm">
        Policies are not available for your role.
      </p>
    );
  }
  if (policies.error) return <RequestProblem error={policies.error} />;
  if (!policies.data) {
    return (
      <p role="status" className="text-sm text-slate-700">
        Loading policies…
      </p>
    );
  }
  const versions = policies.data.items;
  if (versions.length === 0) {
    return (
      <p className="text-sm text-slate-700">No policy version is recorded for your organization.</p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-slate-700">
        Read-only. Limits are whole amounts in minor units (for example cents) of the order&apos;s
        currency; the server records no currency for a policy, so none is shown. The active version
        holds the limits that apply when a request is decided.
      </p>
      <LimitsTable versions={versions} />
      {versions.map((version) => (
        <VersionClauses key={version.id} version={version} />
      ))}
    </div>
  );
}
