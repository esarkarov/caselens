'use client';

import type { ActionId } from '@caselens/contracts';
import { useEffect, useId, useRef, useState } from 'react';

import { useIsSlow } from '@/shared/hooks/use-is-slow';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Modal, ModalActions, ModalCancel, ModalProgress } from '@/shared/ui/modal';
import { unbroken } from '@/shared/ui/unbroken';

import type { PendingApproval } from '../hooks/use-workspace-commands';
import { showPassage } from '../utils/passages';
import { PassageLink } from './passage-link';

export interface ApproveDialogProps {
  readonly approval: PendingApproval | null;
  /** The warnings of the view on the screen, in reading order. */
  readonly warnings: readonly string[];
  /** It was confirmed: nothing is sent twice, and the dialog closes early only once it is slow. */
  readonly sending: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  /** Closes the dialog and leads to the passage. */
  readonly onShow: (elementId: string) => void;
}

/** What the server does once the person confirms: only a refund has a limit. */
const AFTER_CONFIRMING: Readonly<Record<ActionId, string>> = {
  issueRefund:
    'The server checks your limit. Within it, the refund runs at once. Above it, nothing runs before a person with a higher limit approves it.',
  sendReply:
    'It runs as soon as you confirm, and you cannot take it back. In this version sending is simulated: no message reaches the customer.',
  escalateCase: 'No limit applies: it runs as soon as you approve.',
  addNote: 'No limit applies: it runs as soon as you approve.',
};

/** The reply as the customer would get it. A long one scrolls here, so the buttons stay in sight. */
function ReplyText({ children }: Readonly<{ children: string }>) {
  const label = useId();
  const more = useId();
  const box = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    const element = box.current;
    if (element === null) return undefined;
    const observer = new ResizeObserver(() => {
      setCut(element.scrollHeight > element.clientHeight);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <div className="flex min-h-0 flex-col gap-1">
      <p id={label} className="text-label font-semibold text-ink">
        Text of the reply
      </p>
      <div
        ref={box}
        role="region"
        aria-labelledby={label}
        aria-describedby={cut ? more : undefined}
        // A region that scrolls has to be reached with the keyboard.
        tabIndex={0}
        className={cn(
          'max-h-[40dvh] overflow-y-auto rounded-control border border-line bg-pane p-3 wrap-break-word whitespace-pre-line text-ink',
          FOCUS_RING,
        )}
      >
        {unbroken(children)}
      </div>
      {cut ? (
        <p id={more} className="text-label text-ink2">
          Scroll to read the whole text.
        </p>
      ) : null}
    </div>
  );
}

const AgentReason = ({ children }: Readonly<{ children: string }>) => (
  <div>
    <p className="text-label font-semibold text-ink">Agent&apos;s reason</p>
    <p className="wrap-break-word whitespace-pre-line text-ink2">{unbroken(children)}</p>
  </div>
);

/**
 * The last look before an action that may run at once. Nothing is sent before it is confirmed, and
 * then the dialog waits for the answer. When that is slow the person may close it: the request runs
 * on, and the page says so.
 */
export function ApproveDialog({
  approval,
  warnings,
  sending,
  onConfirm,
  onCancel,
  onShow,
}: ApproveDialogProps) {
  const cancel = useRef<HTMLButtonElement>(null);
  const slow = useIsSlow(sending);
  const locked = sending && !slow;
  const [firstWarning] = warnings;
  const one = warnings.length === 1;
  const warningCount = one
    ? '1 warning in this view.'
    : `${String(warnings.length)} warnings in this view.`;
  const reply = approval?.kind === 'reply';
  const pendingWords = reply ? 'Sending…' : 'Approving…';
  return (
    <Modal
      open={approval !== null}
      title={reply ? 'Send this reply to the customer?' : `${approval?.summary ?? ''}?`}
      description={approval === null ? '' : AFTER_CONFIRMING[approval.offer.actionId]}
      initialFocus={cancel}
      onDismiss={onCancel}
      locked={locked}
      focusAfterDismiss={(opener) => {
        // The line that says it still runs takes the focus itself, far from a long card.
        if (sending) return;
        // The card draws no buttons any more once the server would not take its action.
        if (opener?.isConnected === true) opener.focus();
        else if (approval !== null) showPassage(approval.elementId);
      }}
    >
      {approval?.kind === 'reply' ? <ReplyText>{approval.text}</ReplyText> : null}
      {approval?.kind === 'action' && approval.reason !== null ? (
        <AgentReason>{approval.reason}</AgentReason>
      ) : null}
      {firstWarning === undefined ? null : (
        <p>
          {sending ? (
            <span>{warningCount}</span>
          ) : (
            <PassageLink elementId={firstWarning} onShow={onShow}>
              {warningCount}
            </PassageLink>
          )}{' '}
          {one ? 'Read it before you decide.' : 'Read them before you decide.'}
        </p>
      )}
      <ModalProgress words={sending ? pendingWords : null} slow={slow} />
      <ModalActions>
        <ModalCancel ref={cancel} locked={locked}>
          {slow ? 'Close' : 'Cancel'}
        </ModalCancel>
        <Button pending={sending} pendingWords={pendingWords} onClick={onConfirm}>
          {reply ? 'Send reply' : 'Approve'}
        </Button>
      </ModalActions>
    </Modal>
  );
}
