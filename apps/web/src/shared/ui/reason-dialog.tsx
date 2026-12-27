'use client';

import { useId, useRef, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { Modal, ModalCancel, type ModalProps } from '@/shared/ui/modal';

/** The bound of a reject reason on the server: 1 to 500 characters after trimming. */
export const MAX_REASON = 500;

export interface ReasonDialogProps extends Omit<ModalProps, 'children'> {
  readonly confirmLabel: string;
  /** Receives the trimmed reason, which is never empty. */
  readonly onConfirm: (reason: string) => void;
  /** Why nothing can be confirmed any more. The text stays, to be copied. */
  readonly ended?: string | null;
  /** Why the last confirmation came to nothing. The text stays and can be sent again. */
  readonly problem?: string | null;
  /** A confirmation is on its way: the text can't change and nothing is sent twice. */
  readonly sending?: boolean;
}

function ReasonForm({
  confirmLabel,
  onConfirm,
  ended = null,
  problem = null,
  sending = false,
}: Pick<ReasonDialogProps, 'confirmLabel' | 'onConfirm' | 'ended' | 'problem' | 'sending'>) {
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
        <p role="alert" className="font-medium text-bad">
          {ended} Your reason was not saved. You can copy it from here.
        </p>
      )}
      {problem === null || ended !== null ? null : (
        <p role="alert" className="font-medium text-bad">
          {problem}
        </p>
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
        <p id={errorId} role="alert" className="font-medium text-bad">
          Enter a reason before you reject.
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2.5">
        <ModalCancel>{ended === null ? 'Cancel' : 'Close'}</ModalCancel>
        {ended === null ? (
          <Button type="submit" variant="outline" aria-disabled={sending ? true : undefined}>
            {confirmLabel}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Asks why before a reject is sent; nothing is confirmed without a reason. */
export function ReasonDialog({
  confirmLabel,
  onConfirm,
  ended,
  problem,
  sending,
  ...modal
}: ReasonDialogProps) {
  return (
    <Modal {...modal}>
      <ReasonForm
        confirmLabel={confirmLabel}
        onConfirm={onConfirm}
        ended={ended ?? null}
        problem={problem ?? null}
        sending={sending ?? false}
      />
    </Modal>
  );
}
