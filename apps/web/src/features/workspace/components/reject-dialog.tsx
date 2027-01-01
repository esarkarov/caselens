'use client';

import { ReasonDialog } from '@/shared/ui/reason-dialog';

import type { PendingRejection } from '../utils/rejection-end';

export interface RejectDialogProps {
  readonly rejection: PendingRejection | null;
  /** What became of the request while the reason was being typed. */
  readonly ended: string | null;
  /** Why the server did not store the last try; the reason stays and can be sent again. */
  readonly problem: string | null;
  /** The server may have stored that try all the same. */
  readonly problemUnknown: boolean;
  readonly sending: boolean;
  readonly onConfirm: (reason: string) => void;
  readonly onCancel: () => void;
}

/** A card rejects a proposal nobody requested; the panel rejects a request that is waiting. */
const WORDS = {
  card: {
    title: 'Reject this proposal?',
    ask: 'Say why you reject it. Nothing runs and no run is started. Your reason is stored in the case, and the next run is told.',
    confirm: 'Reject proposal',
  },
  panel: {
    title: 'Reject this request?',
    ask: 'Say why you reject it. Nothing runs, and the agent is told your reason.',
    confirm: 'Reject request',
  },
} as const;

/** Asks why before a reject is sent; nothing is sent without a reason. */
export function RejectDialog({
  rejection,
  ended,
  problem,
  problemUnknown,
  sending,
  onConfirm,
  onCancel,
}: RejectDialogProps) {
  const words = WORDS[rejection?.source ?? 'card'];
  return (
    <ReasonDialog
      open={rejection !== null}
      ended={ended}
      problem={problem}
      problemUnknown={problemUnknown}
      sending={sending}
      title={words.title}
      description={rejection?.summary == null ? words.ask : `${rejection.summary}. ${words.ask}`}
      confirmLabel={words.confirm}
      onConfirm={onConfirm}
      onDismiss={onCancel}
      focusAfterDismiss={(opener) => {
        // A cancel from the card is answered by the notice, which takes focus itself; while the
        // rejection is still on its way there is no answer yet.
        if (rejection?.source === 'panel' || sending) opener?.focus();
      }}
    />
  );
}
