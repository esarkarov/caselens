'use client';

import { useId, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';
import { Modal, ModalCancel, type ModalProps } from '@/shared/ui/modal';

/** The bound of a reject reason on the server: 1 to 500 characters after trimming. */
export const MAX_REASON = 500;

export interface ReasonDialogProps extends Omit<ModalProps, 'children'> {
  readonly confirmLabel: string;
  /** Receives the trimmed reason, which is never empty. */
  readonly onConfirm: (reason: string) => void;
}

function ReasonForm({
  confirmLabel,
  onConfirm,
}: Pick<ReasonDialogProps, 'confirmLabel' | 'onConfirm'>) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const fieldId = useId();
  const errorId = useId();

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = reason.trim();
    if (trimmed === '') setMissing(true);
    else onConfirm(trimmed);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor={fieldId} className="font-medium">
        Reason
      </label>
      <textarea
        id={fieldId}
        rows={4}
        required
        maxLength={MAX_REASON}
        value={reason}
        aria-invalid={missing}
        aria-describedby={missing ? errorId : undefined}
        onChange={(event) => {
          setReason(event.target.value);
          if (missing) setMissing(false);
        }}
        className="w-full rounded-md border border-slate-400 p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      />
      {missing ? (
        <p id={errorId} className="font-medium text-red-800">
          Enter a reason before you reject.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{confirmLabel}</Button>
        <ModalCancel />
      </div>
    </form>
  );
}

/** Asks why before a reject is sent; nothing is confirmed without a reason. */
export function ReasonDialog({ confirmLabel, onConfirm, ...modal }: ReasonDialogProps) {
  return (
    <Modal {...modal}>
      <ReasonForm confirmLabel={confirmLabel} onConfirm={onConfirm} />
    </Modal>
  );
}
