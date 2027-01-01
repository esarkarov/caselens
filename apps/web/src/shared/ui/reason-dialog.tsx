'use client';

import { useId, useRef, useState, type SyntheticEvent } from 'react';

import { useIsSlow } from '@/shared/hooks/use-is-slow';
import type { Tone } from '@/shared/models/tone';
import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { FieldProblem } from '@/shared/ui/field-problem';
import { Message } from '@/shared/ui/message';
import {
  Modal,
  ModalActions,
  ModalCancel,
  ModalProgress,
  type ModalProps,
} from '@/shared/ui/modal';
import { resultNotKnown, titleAndDetail } from '@/shared/utils/title-and-detail';

/** The bound of a reject reason on the server: 1 to 500 characters after trimming. */
export const MAX_REASON = 500;

export interface ReasonDialogProps extends Omit<ModalProps, 'children' | 'locked'> {
  readonly confirmLabel: string;
  /** Receives the trimmed reason, which is never empty. */
  readonly onConfirm: (reason: string) => void;
  /** Why nothing can be confirmed any more. The text stays, to be copied. */
  readonly ended?: string | null;
  /** `progress` when somebody else has decided meanwhile, which is no error. */
  readonly endedTone?: Tone;
  /** Why the last confirmation came to nothing. The text stays and can be sent again. */
  readonly problem?: string | null;
  /** The server may have stored that confirmation all the same. */
  readonly problemUnknown?: boolean;
  /**
   * A confirmation is on its way: the text can't change, nothing is sent twice, and the dialog can
   * be closed only once the answer is slow.
   */
  readonly sending?: boolean;
}

function ReasonForm({
  confirmLabel,
  onConfirm,
  ended = null,
  endedTone = 'problem',
  problem = null,
  problemUnknown = false,
  sending = false,
  slow,
}: Pick<
  ReasonDialogProps,
  'confirmLabel' | 'onConfirm' | 'ended' | 'endedTone' | 'problem' | 'problemUnknown' | 'sending'
> &
  Readonly<{ slow: boolean }>) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const fieldId = useId();
  const limitId = useId();
  const errorId = useId();

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (ended !== null || sending) return;
    const trimmed = reason.trim();
    if (trimmed === '') {
      setMissing(true);
      field.current?.focus();
    } else onConfirm(trimmed);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      {ended === null ? null : (
        <Message
          tone={endedTone}
          title={ended}
          detail="Your reason was not saved. You can copy it from here."
          live={{ role: 'alert' }}
        />
      )}
      {problem === null || ended !== null ? null : (
        <Message
          tone={problemUnknown ? 'warning' : 'problem'}
          {...(problemUnknown ? resultNotKnown(problem) : titleAndDetail(problem))}
          live={{ role: 'alert' }}
        />
      )}
      <label htmlFor={fieldId} className={FIELD_LABEL}>
        Reason
      </label>
      <textarea
        ref={field}
        id={fieldId}
        rows={4}
        required
        readOnly={ended !== null || sending}
        maxLength={MAX_REASON}
        value={reason}
        aria-invalid={missing}
        aria-describedby={missing ? `${errorId} ${limitId}` : limitId}
        onChange={(event) => {
          setReason(event.target.value);
          if (missing) setMissing(false);
        }}
        className={`w-full ${FIELD}`}
      />
      <p id={limitId} className="text-label text-muted">
        At most {MAX_REASON} characters.
      </p>
      {missing && ended === null ? (
        <FieldProblem id={errorId}>Enter a reason before you reject.</FieldProblem>
      ) : null}
      <ModalProgress words={sending ? 'Rejecting…' : null} slow={slow} />
      <ModalActions>
        <ModalCancel locked={sending && !slow}>
          {ended === null && !slow ? 'Cancel' : 'Close'}
        </ModalCancel>
        {ended === null ? (
          <Button type="submit" variant="outline" pending={sending} pendingWords="Rejecting…">
            {confirmLabel}
          </Button>
        ) : null}
      </ModalActions>
    </form>
  );
}

/** Asks why before a reject is sent; nothing is confirmed without a reason. */
export function ReasonDialog({
  confirmLabel,
  onConfirm,
  ended,
  endedTone = 'problem',
  problem,
  problemUnknown,
  sending = false,
  ...modal
}: ReasonDialogProps) {
  const slow = useIsSlow(sending);
  return (
    <Modal {...modal} locked={sending && !slow}>
      <ReasonForm
        confirmLabel={confirmLabel}
        onConfirm={onConfirm}
        ended={ended ?? null}
        endedTone={endedTone}
        problem={problem ?? null}
        problemUnknown={problemUnknown ?? false}
        sending={sending}
        slow={slow}
      />
    </Modal>
  );
}
