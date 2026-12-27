'use client';

import type { ApprovalDecisionRequest, ApprovalItem } from '@caselens/contracts';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { unbroken } from '@/shared/ui/unbroken';

import { deciderWords } from '../approval-need';
import type { DecisionStanding } from '../decision-standing';
import { decisionWords } from '../decision-words';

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

export const CaseLink = ({ item }: Readonly<{ item: ApprovalItem }>) => (
  <Link
    className={`font-mono font-medium text-accent underline underline-offset-3 ${FOCUS_RING}`}
    href={`/cases/${item.caseId}`}
  >
    {unbroken(item.caseRef)}
  </Link>
);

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
        'flex flex-col gap-2.5 self-start border-l-5 bg-pane px-5 pt-4.5 pb-5 text-side-pane text-ink2 max-lg:self-stretch @min-[600px]/request:ml-31 @min-[860px]/request:ml-0',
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
        <p>{standing.why}</p>
      </Panel>
    );
  }
  const required = action.approval?.requiredRole ?? 'manager';
  if (standing.kind === 'own') {
    return (
      <Panel title="You sent this request" active={false}>
        <p>Someone else has to decide it: {deciderWords(required)}.</p>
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
          aria-label={sending === 'approve' ? undefined : `${words.approve}: ${name}`}
          disabled={busy || action.summary === null}
          onClick={onApprove}
        >
          {sending === 'approve' ? 'Approving…' : words.approve}
        </Button>
      ) : (
        <p className="font-semibold text-ink">Only {deciderWords(required)} can approve it.</p>
      )}
      <Button
        variant="outline"
        className="w-full"
        aria-label={sending === 'reject' ? undefined : `Reject…: ${name}`}
        disabled={busy}
        onClick={onReject}
      >
        {sending === 'reject' ? 'Rejecting…' : 'Reject…'}
      </Button>
      <p>
        {canApprove ? `${words.approving} ` : null}Rejecting needs a reason, which{' '}
        {action.requestedBy.name} sees.
      </p>
    </Panel>
  );
}
