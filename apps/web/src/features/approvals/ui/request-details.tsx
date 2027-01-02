import { unbroken } from '@/shared/ui/unbroken';

import type { ApprovalRequest } from '../models/approval-request';
import { describeResult } from '../utils/decision';
import { AuthoredPart } from './authored-part';
import { RequestFact } from './request-fact';
import { RequestTime } from './request-time';

interface RequestDetailsProps {
  approvalRequest: ApprovalRequest;
}

export function RequestDetails({ approvalRequest }: Readonly<RequestDetailsProps>) {
  const { requestedBy, requestedAt, expiresAt, approvalStatus, outcome } = approvalRequest;
  const { decidedBy, decidedAt, decisionReason, isWithdrawn } = approvalRequest;
  return (
    <AuthoredPart author="person" detail="Sent by a person">
      <dl className="flex flex-col gap-x-8.5 gap-y-3 @min-[600px]/request:flex-row @min-[600px]/request:flex-wrap">
        <RequestFact label="Requested by">{requestedBy.name}</RequestFact>
        <RequestFact label="Sent">
          <RequestTime at={requestedAt} />
        </RequestFact>
        {outcome === null ? (
          <RequestFact label="Expires">
            {expiresAt === null ? 'Unknown' : <RequestTime at={expiresAt} />}
          </RequestFact>
        ) : (
          <>
            {decidedBy === null ? null : (
              <RequestFact label={isWithdrawn ? 'Withdrawn by' : 'Decided by'}>
                {decidedBy.name}
              </RequestFact>
            )}
            {decidedAt === null ? null : (
              <RequestFact label={approvalStatus === 'expired' ? 'Expired' : 'Decided'}>
                <RequestTime at={decidedAt} />
              </RequestFact>
            )}
          </>
        )}
      </dl>
      {outcome === null ? null : (
        <dl className="mt-3 flex flex-col gap-3">
          {decisionReason === null ? null : (
            <RequestFact label="Reason">{unbroken(decisionReason)}</RequestFact>
          )}
          <RequestFact label="Result">{unbroken(describeResult(outcome))}</RequestFact>
        </dl>
      )}
    </AuthoredPart>
  );
}
