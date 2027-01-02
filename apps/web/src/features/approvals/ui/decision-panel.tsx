'use client';

import type { ApprovalDecisionRequest, ApprovalItem, Role } from '@caselens/contracts';
import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';
import { Button } from '@/shared/ui/button';

import { DECISION_PANEL_PLACE } from '../constants/request-layout';
import type { ClosedReason, DecisionStanding } from '../models/decision-standing';
import { approverLabel } from '../utils/approval-need';
import { describeClosedReason, describeDecisionControls } from '../utils/decision-control-words';
import { isDescribedByServer } from '../utils/decision-rules';
import { CaseLink } from './case-link';

export interface DecisionPanelProps {
  readonly approvalRequest: ApprovalItem;
  readonly standing: DecisionStanding;
  /** The decision on its way for this request, or null. */
  readonly sending: ApprovalDecisionRequest['decision'] | null;
  /** A decision on any request is on its way, so no other starts. */
  readonly busy: boolean;
  readonly onApprove: () => void;
  readonly onReject: () => void;
}

function Panel({
  title,
  active,
  children,
}: Readonly<{ title: string; active: boolean; children: ReactNode }>) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'flex flex-col gap-2.5 border-l-5 bg-pane px-5 pt-4.5 pb-5 text-ink2',
        DECISION_PANEL_PLACE,
        active ? 'border-accent' : 'border-line',
      )}
    >
      <h3 id={headingId} className="text-queue-subject text-ink">
        {title}
      </h3>
      {children}
    </section>
  );
}

const ClosedRequest = ({ reason }: Readonly<{ reason: ClosedReason }>) => (
  <Panel title="No decision to make" active={false}>
    <p>{describeClosedReason(reason)}</p>
  </Panel>
);

const OwnRequest = ({
  approvalRequest,
  requiredRole,
}: Readonly<{ approvalRequest: ApprovalItem; requiredRole: Role }>) => (
  <Panel title="You sent this request" active={false}>
    <p>Someone else has to decide it: {approverLabel(requiredRole)}.</p>
    <p>
      To withdraw it, open case <CaseLink approvalRequest={approvalRequest} /> and choose “Reject
      this request” under Requests.
    </p>
  </Panel>
);

interface DecisionControlsProps extends DecisionPanelProps {
  readonly standing: Extract<DecisionStanding, { kind: 'open' | 'reject_only' }>;
}

function DecisionControls({
  approvalRequest,
  standing,
  sending,
  busy,
  onApprove,
  onReject,
}: DecisionControlsProps) {
  const { action } = approvalRequest;
  const words = describeDecisionControls(approvalRequest);
  const name = action.summary ?? `case ${approvalRequest.caseRef}`;
  const canApprove = standing.kind === 'open';
  return (
    <Panel title="Your decision" active>
      <p>
        Read case <CaseLink approvalRequest={approvalRequest} /> first. This page does not show the
        agent’s warnings.
      </p>
      {canApprove ? (
        <Button
          className="w-full"
          aria-label={sending === 'approve' ? undefined : `${words.approveLabel}: ${name}`}
          disabled={(busy && sending !== 'approve') || !isDescribedByServer(action)}
          pending={sending === 'approve'}
          pendingWords="Approving…"
          onClick={onApprove}
        >
          {words.approveLabel}
        </Button>
      ) : (
        <p className="font-semibold text-ink">
          Only {approverLabel(standing.requiredRole)} can approve it.
        </p>
      )}
      <Button
        variant="outline"
        className="w-full"
        aria-label={sending === 'reject' ? undefined : `Reject…: ${name}`}
        disabled={busy && sending !== 'reject'}
        pending={sending === 'reject'}
        pendingWords="Rejecting…"
        onClick={onReject}
      >
        Reject…
      </Button>
      <p>
        {canApprove ? `${words.approveEffect} ` : null}Rejecting needs a reason, which{' '}
        {action.requestedBy.name} sees.
      </p>
    </Panel>
  );
}

/** What this person can do with one waiting request. Whatever is shown, the server decides. */
export function DecisionPanel({ standing, ...controls }: DecisionPanelProps) {
  switch (standing.kind) {
    case 'closed':
      return <ClosedRequest reason={standing.reason} />;
    case 'own':
      return (
        <OwnRequest
          approvalRequest={controls.approvalRequest}
          requiredRole={standing.requiredRole}
        />
      );
    case 'open':
    case 'reject_only':
      return <DecisionControls standing={standing} {...controls} />;
  }
}
