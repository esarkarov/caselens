'use client';

import type { ApprovalItem, PolicyVersionSummary } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { ACTION_LABELS } from '@/shared/constants/action-words';
import { ROLE_WORDS } from '@/shared/constants/role-labels';
import { unbroken } from '@/shared/ui/unbroken';
import { formatMinor } from '@/shared/utils/money';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { describeApprovalNeed, describeEarlierRefunds } from '../utils/approval-need';
import { policyOfRequest } from '../utils/approver-rules';
import { decidedApprovalOf } from '../utils/decision-rules';
import { describeResult } from '../utils/explain-decision';
import { parseRefundRequest } from '../utils/refund-request';
import { AuthoredPart } from './authored-part';
import { CaseLink } from './case-link';

/** The measures of one request, shared with `request-skeleton.tsx`, so that nothing jumps. */
export const REQUEST = '@container/request py-8.5 text-body';
export const REQUEST_COLUMNS =
  'grid gap-x-11 gap-y-5 @min-[860px]/request:grid-cols-[minmax(0,1fr)_276px]';

const Time = ({ at }: Readonly<{ at: string }>) => (
  <time dateTime={at}>{formatUtcDateTime(at)}</time>
);

const Fact = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <div className="min-w-0">
    <dt className="text-label text-muted">{label}</dt>
    <dd className="text-passage-heading wrap-break-word">{children}</dd>
  </div>
);

/** What approving would do, in the server's words and values. */
function Effect({ item }: Readonly<{ item: ApprovalItem }>) {
  const { action } = item;
  const label = ACTION_LABELS[action.actionId];
  const refund = parseRefundRequest(action);
  if (action.summary === null) {
    return (
      <>
        <h2 className="text-view-heading">
          {label}: the server could not describe it, so it cannot be approved
        </h2>
        <p className="mt-2 text-lead">
          Case <CaseLink item={item} />
        </p>
      </>
    );
  }
  if (refund === null) {
    return (
      <>
        <h2 className="text-view-heading wrap-break-word">{unbroken(action.summary)}</h2>
        <p className="mt-2 text-lead">
          {label}, case <CaseLink item={item} />
        </p>
      </>
    );
  }
  return (
    <>
      <h2 className="text-amount wrap-anywhere">
        <span className="sr-only">{action.summary}</span>
        <span aria-hidden="true">
          {formatMinor(refund.amountMinor, null)}{' '}
          <span className="text-view-heading">{refund.currency}</span>
        </span>
      </h2>
      <p className="mt-2 max-w-[62ch] text-lead">
        Refund on order{' '}
        <span className="font-mono wrap-break-word">{unbroken(refund.orderId)}</span>, case{' '}
        <CaseLink item={item} />
      </p>
    </>
  );
}

/** The policy of a waiting request; a decided one only keeps the role that was needed. */
function Policy({
  item,
  policies,
}: Readonly<{ item: ApprovalItem; policies: readonly PolicyVersionSummary[] | undefined }>) {
  const { action } = item;
  const decided = decidedApprovalOf(action);
  if (decided !== null) {
    return (
      <AuthoredPart author="policy" detail="Needed role">
        <p>Needed approval by {ROLE_WORDS[decided.requiredRole]}.</p>
      </AuthoredPart>
    );
  }
  const policy = action.actionId === 'issueRefund' ? policyOfRequest(policies, action) : null;
  const earlier = describeEarlierRefunds(item);
  return (
    <AuthoredPart
      author="policy"
      detail={policy === null ? 'Needed role' : `Refund limits, v${String(policy.version)}`}
    >
      <h3 className="text-passage-heading">Why it needs approval</h3>
      <p>{describeApprovalNeed(item, policy)}</p>
      {earlier === null ? null : <p className="mt-1.5 font-semibold">{earlier}</p>}
    </AuthoredPart>
  );
}

function Request({ item }: Readonly<{ item: ApprovalItem }>) {
  const { action } = item;
  const { approval, requestedBy } = action;
  const decided = decidedApprovalOf(action);
  const withdrawn = decided?.decidedBy?.userId === requestedBy.userId;
  const reason = decided?.reason ?? action.decisionReason;
  return (
    <AuthoredPart author="person" detail="Sent by a person">
      <dl className="flex flex-col gap-x-8.5 gap-y-3 @min-[600px]/request:flex-row @min-[600px]/request:flex-wrap">
        <Fact label="Requested by">{requestedBy.name}</Fact>
        <Fact label="Sent">
          <Time at={action.createdAt} />
        </Fact>
        {decided === null ? (
          <Fact label="Expires">
            {approval === null ? 'Unknown' : <Time at={approval.expiresAt} />}
          </Fact>
        ) : (
          <>
            {decided.decidedBy === null ? null : (
              <Fact label={withdrawn ? 'Withdrawn by' : 'Decided by'}>
                {decided.decidedBy.name}
              </Fact>
            )}
            {decided.decidedAt === null ? null : (
              <Fact label={decided.status === 'expired' ? 'Expired' : 'Decided'}>
                <Time at={decided.decidedAt} />
              </Fact>
            )}
          </>
        )}
      </dl>
      {decided === null ? null : (
        <dl className="mt-3 flex flex-col gap-3">
          {reason === null ? null : <Fact label="Reason">{unbroken(reason)}</Fact>}
          <Fact label="Result">{unbroken(describeResult(action))}</Fact>
        </dl>
      )}
    </AuthoredPart>
  );
}

export interface ApprovalCardProps {
  readonly item: ApprovalItem;
  readonly policies: readonly PolicyVersionSummary[] | undefined;
  /** The decision panel of a waiting request. */
  readonly children?: ReactNode;
}

/** One request as the server stored it. Text the agent wrote, such as a card title, is not here. */
export function ApprovalCard({ item, policies, children }: ApprovalCardProps) {
  return (
    <li className={REQUEST}>
      <article className={REQUEST_COLUMNS}>
        <div className="min-w-0">
          <AuthoredPart author="record" detail="Effect written by the server">
            <Effect item={item} />
          </AuthoredPart>
          <Policy item={item} policies={policies} />
          <Request item={item} />
        </div>
        {children}
      </article>
    </li>
  );
}
