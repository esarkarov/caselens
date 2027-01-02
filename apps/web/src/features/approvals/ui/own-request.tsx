'use client';

import type { Role } from '@caselens/contracts';

import type { ApprovalRequest } from '../models/approval-request';
import { describeApprovers } from '../utils/approval-policy';
import { CaseLink } from './case-link';
import { DecisionPanelFrame } from './decision-panel-frame';

interface OwnRequestProps {
  approvalRequest: ApprovalRequest;
  requiredRole: Role;
}

export function OwnRequest({ approvalRequest, requiredRole }: Readonly<OwnRequestProps>) {
  return (
    <DecisionPanelFrame title="You sent this request" isActive={false}>
      <p>Someone else has to decide it: {describeApprovers(requiredRole)}.</p>
      <p>
        To withdraw it, open case <CaseLink approvalRequest={approvalRequest} /> and choose “Reject
        this request” under Requests.
      </p>
    </DecisionPanelFrame>
  );
}
