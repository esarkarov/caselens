import type { ApprovalItem } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { unbroken } from '@/shared/ui/unbroken';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { decidedApprovalOf } from '../utils/decision-rules';
import { describeResult } from '../utils/explain-decision';
import { AuthoredPart } from './authored-part';

const Time = ({ at }: Readonly<{ at: string }>) => (
  <time dateTime={at}>{formatUtcDateTime(at)}</time>
);

const Fact = ({ label, children }: Readonly<{ label: string; children: ReactNode }>) => (
  <div className="min-w-0">
    <dt className="text-label text-muted">{label}</dt>
    <dd className="text-passage-heading wrap-break-word">{children}</dd>
  </div>
);

/** Who sent a request and when, and for a decided one who decided it and what came of it. */
export function RequestDetails({ approvalRequest }: Readonly<{ approvalRequest: ApprovalItem }>) {
  const { action } = approvalRequest;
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
