import type { PolicyVersionSummary } from '@caselens/contracts';

import { ROLE_WORDS } from '@/shared/constants/role-labels';

import type { ApprovalRequest } from '../models/approval-request';
import {
  describeApprovalNeed,
  describeEarlierRefunds,
  findPolicyOfRequest,
} from '../utils/approval-policy';
import { AuthoredPart } from './authored-part';

interface RequestPolicyProps {
  approvalRequest: ApprovalRequest;
  policies: readonly PolicyVersionSummary[] | undefined;
}

export function RequestPolicy({ approvalRequest, policies }: Readonly<RequestPolicyProps>) {
  const { approval, outcome } = approvalRequest;
  if (approval !== null && outcome !== null) {
    return (
      <AuthoredPart author="policy" detail="Needed role">
        <p>Needed approval by {ROLE_WORDS[approval.requiredRole]}.</p>
      </AuthoredPart>
    );
  }

  const policy = findPolicyOfRequest(policies, approvalRequest);
  const earlierRefunds = describeEarlierRefunds(approvalRequest);
  return (
    <AuthoredPart
      author="policy"
      detail={policy === null ? 'Needed role' : `Refund limits, v${String(policy.version)}`}
    >
      <h3 className="text-passage-heading">Why it needs approval</h3>
      <p>{describeApprovalNeed(approvalRequest, policy)}</p>
      {earlierRefunds === null ? null : <p className="mt-1.5 font-semibold">{earlierRefunds}</p>}
    </AuthoredPart>
  );
}
