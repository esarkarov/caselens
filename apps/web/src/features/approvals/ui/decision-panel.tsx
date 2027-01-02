'use client';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionStanding } from '../models/decision';
import type { DecisionInFlight, UnconfirmedDecision } from '../models/queue';
import { ClosedRequest } from './closed-request';
import { DecisionControls } from './decision-controls';
import { OwnRequest } from './own-request';

interface DecisionPanelProps {
  approvalRequest: ApprovalRequest;
  standing: DecisionStanding;
  decisionInFlight: DecisionInFlight | null;
  onStartDecision: (unconfirmedDecision: UnconfirmedDecision) => void;
}

export function DecisionPanel({
  approvalRequest,
  standing,
  decisionInFlight,
  onStartDecision,
}: Readonly<DecisionPanelProps>) {
  switch (standing.kind) {
    case 'closed':
      return <ClosedRequest reason={standing.reason} />;
    case 'own':
      return <OwnRequest approvalRequest={approvalRequest} requiredRole={standing.requiredRole} />;
    case 'open':
    case 'reject_only':
      return (
        <DecisionControls
          approvalRequest={approvalRequest}
          standing={standing}
          decisionInFlight={decisionInFlight}
          onStartDecision={onStartDecision}
        />
      );
  }
}
