import type { ApprovalItem, PolicyVersionSummary } from '@caselens/contracts';

import { ROLE_WORDS } from '@/shared/constants/role-labels';

import { describeApprovalNeed, describeEarlierRefunds } from '../utils/approval-need';
import { policyOfRequest } from '../utils/approver-rules';
import { decidedApprovalOf } from '../utils/decision-rules';
import { AuthoredPart } from './authored-part';

export interface RequestPolicyProps {
  readonly approvalRequest: ApprovalItem;
  readonly policies: readonly PolicyVersionSummary[] | undefined;
}

/** The policy of a waiting request; a decided one only keeps the role that was needed. */
export function RequestPolicy({ approvalRequest, policies }: RequestPolicyProps) {
  const { action } = approvalRequest;
  const decided = decidedApprovalOf(action);
  if (decided !== null) {
    return (
      <AuthoredPart author="policy" detail="Needed role">
        <p>Needed approval by {ROLE_WORDS[decided.requiredRole]}.</p>
      </AuthoredPart>
    );
  }
  const policy = action.actionId === 'issueRefund' ? policyOfRequest(policies, action) : null;
  const earlier = describeEarlierRefunds(approvalRequest);
  return (
    <AuthoredPart
      author="policy"
      detail={policy === null ? 'Needed role' : `Refund limits, v${String(policy.version)}`}
    >
      <h3 className="text-passage-heading">Why it needs approval</h3>
      <p>{describeApprovalNeed(approvalRequest, policy)}</p>
      {earlier === null ? null : <p className="mt-1.5 font-semibold">{earlier}</p>}
    </AuthoredPart>
  );
}
