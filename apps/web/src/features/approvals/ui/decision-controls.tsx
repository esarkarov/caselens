'use client';

import { Button } from '@/shared/ui/button';

import type { ApprovalRequest } from '../models/approval-request';
import type { DecisionStanding } from '../models/decision';
import type { DecisionInFlight, UnconfirmedDecision } from '../models/queue';
import { describeApprovers } from '../utils/approval-policy';
import { describeDecisionControls } from '../utils/decision';
import { findKindInFlight } from '../utils/queue';
import { CaseLink } from './case-link';
import { DecisionPanelFrame } from './decision-panel-frame';

interface DecisionControlsProps {
  approvalRequest: ApprovalRequest;
  standing: Extract<DecisionStanding, { kind: 'open' | 'reject_only' }>;
  decisionInFlight: DecisionInFlight | null;
  onStartDecision: (unconfirmedDecision: UnconfirmedDecision) => void;
}

export function DecisionControls({
  approvalRequest,
  standing,
  decisionInFlight,
  onStartDecision,
}: Readonly<DecisionControlsProps>) {
  const { summary, caseReference, requestedBy } = approvalRequest;
  const words = describeDecisionControls(approvalRequest);
  const requestName = summary ?? `case ${caseReference}`;
  const kindInFlight = findKindInFlight(approvalRequest, decisionInFlight);
  const isApproving = kindInFlight === 'approve';
  const isRejecting = kindInFlight === 'reject';
  const isBusy = decisionInFlight !== null;
  const canBeApproved = summary !== null;

  function handleApprove() {
    onStartDecision({ approvalRequest, kind: 'approve' });
  }

  function handleReject() {
    onStartDecision({ approvalRequest, kind: 'reject' });
  }

  return (
    <DecisionPanelFrame title="Your decision" isActive>
      <p>
        Read case <CaseLink approvalRequest={approvalRequest} /> first. This page does not show the
        agent’s warnings.
      </p>
      {standing.kind === 'open' ? (
        <Button
          className="w-full"
          aria-label={isApproving ? undefined : `${words.approveLabel}: ${requestName}`}
          disabled={(isBusy && !isApproving) || !canBeApproved}
          pending={isApproving}
          pendingWords="Approving…"
          onClick={handleApprove}
        >
          {words.approveLabel}
        </Button>
      ) : (
        <p className="font-semibold text-ink">
          Only {describeApprovers(standing.requiredRole)} can approve it.
        </p>
      )}
      <Button
        variant="outline"
        className="w-full"
        aria-label={isRejecting ? undefined : `Reject…: ${requestName}`}
        disabled={isBusy && !isRejecting}
        pending={isRejecting}
        pendingWords="Rejecting…"
        onClick={handleReject}
      >
        Reject…
      </Button>
      <p>
        {standing.kind === 'open' ? `${words.approveEffect} ` : null}Rejecting needs a reason, which{' '}
        {requestedBy.name} sees.
      </p>
    </DecisionPanelFrame>
  );
}
