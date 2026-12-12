'use client';

import { Dialog } from 'radix-ui';
import { useId, useRef, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';

import type { PendingRejection } from '../use-workspace-commands';

/** The bound of the reject reason in the interactions route: 1 to 500 characters after trimming. */
export const MAX_REJECT_REASON = 500;

export interface RejectDialogProps {
  readonly rejection: PendingRejection | null;
  readonly onConfirm: (reason: string) => void;
  readonly onCancel: () => void;
}

/** Asks the requester why before a reject is sent; nothing is sent without a reason. */
export function RejectDialog({ rejection, onConfirm, onCancel }: RejectDialogProps) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const returnFocus = useRef(false);
  const opener = useRef<HTMLElement | null>(null);
  const fieldId = useId();
  const errorId = useId();

  const reset = () => {
    setReason('');
    setMissing(false);
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (reason.trim() === '') {
      setMissing(true);
      return;
    }
    returnFocus.current = false;
    reset();
    onConfirm(reason);
  };

  return (
    <Dialog.Root
      open={rejection !== null}
      onOpenChange={(open) => {
        if (open) return;
        returnFocus.current = rejection?.source === 'panel';
        reset();
        onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-900/40" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 flex w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg bg-white p-6 text-sm text-slate-900 shadow-lg"
          onOpenAutoFocus={() => {
            opener.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            // A cancel from the panel returns to its button; otherwise the notice takes focus.
            event.preventDefault();
            if (returnFocus.current) opener.current?.focus();
            opener.current = null;
          }}
        >
          <Dialog.Title className="text-lg font-semibold">Reject this request</Dialog.Title>
          <Dialog.Description className="text-slate-700">
            {rejection?.summary == null
              ? 'Say why you reject it. Nothing runs, and the agent is told your reason.'
              : `${rejection.summary}. Say why you reject it. Nothing runs, and the agent is told your reason.`}
          </Dialog.Description>
          <form noValidate onSubmit={submit} className="flex flex-col gap-3">
            <label htmlFor={fieldId} className="font-medium">
              Reason
            </label>
            <textarea
              id={fieldId}
              rows={4}
              required
              maxLength={MAX_REJECT_REASON}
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
              <Button type="submit">Reject request</Button>
              <Dialog.Close asChild>
                <Button variant="secondary">Cancel</Button>
              </Dialog.Close>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
