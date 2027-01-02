'use client';

import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';
import { Button } from '@/shared/ui/button';

import type { DecisionStanding } from '../models/decision-standing';
import { approverWords } from '../utils/approval-need';
import { decisionWords, describeClosedReason } from '../utils/decision-words';
import { CaseLink } from './case-link';

export interface DecisionPanelProps {
  readonly item: ApprovalItem;
  readonly standing: DecisionStanding;
  /** The decision on its way for this request, or null. */
  readonly sending: ApprovalDecisionRequest['decision'] | null;
  /** A decision on any request is on its way, so no other starts. */
  readonly busy: boolean;
  readonly onApprove: () => void;
  readonly onReject: () => void;
}

/** Where the panel stands in a request, shared with `request-skeleton.tsx`. */
export const PANEL_PLACE =
  'self-start text-side-pane max-lg:self-stretch @min-[600px]/request:ml-31 @min-[860px]/request:ml-0';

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
        PANEL_PLACE,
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

/** What this person can do with one waiting request. Whatever is shown, the server decides. */
export function DecisionPanel({
  item,
  standing,
  sending,
  busy,
  onApprove,
  onReject,
}: DecisionPanelProps) {
  const { action } = item;
  if (standing.kind === 'closed') {
    return (
      <Panel title="No decision to make" active={false}>
        <p>{describeClosedReason(standing.reason)}</p>
      </Panel>
    );
  }
  if (standing.kind === 'own') {
    return (
      <Panel title="You sent this request" active={false}>
        <p>Someone else has to decide it: {approverWords(standing.requiredRole)}.</p>
        <p>
          To withdraw it, open case <CaseLink item={item} /> and choose “Reject this request” under
          Requests.
        </p>
      </Panel>
    );
  }

  const words = decisionWords(item);
  const name = action.summary ?? `case ${item.caseRef}`;
  const canApprove = standing.kind === 'open';
  return (
    <Panel title="Your decision" active>
      <p>
        Read case <CaseLink item={item} /> first. This page does not show the agent’s warnings.
      </p>
      {canApprove ? (
        <Button
          className="w-full"
          aria-label={sending === 'approve' ? undefined : `${words.approveLabel}: ${name}`}
          disabled={(busy && sending !== 'approve') || action.summary === null}
          pending={sending === 'approve'}
          pendingWords="Approving…"
          onClick={onApprove}
        >
          {words.approveLabel}
        </Button>
      ) : (
        <p className="font-semibold text-ink">
          Only {approverWords(standing.requiredRole)} can approve it.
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
