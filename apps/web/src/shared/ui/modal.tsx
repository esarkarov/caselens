'use client';

import { Dialog } from 'radix-ui';
import { useRef, type ReactNode, type Ref, type RefObject } from 'react';

import { Button } from '@/shared/ui/button';
import { Message } from '@/shared/ui/message';
import { unbroken } from '@/shared/ui/unbroken';

export interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  /** What the person would lose. It is part of the description that is read out. */
  readonly warning?: string | undefined;
  /** Escape, a click outside or the cancel button; a confirmed dialog closes through `open`. */
  readonly onDismiss: () => void;
  /** Its request is on its way: it cannot be dismissed until the answer comes. */
  readonly locked?: boolean;
  /**
   * Places focus after a dismissal. Without it, and after a confirmation, the focus goes back to
   * the opener, unless something has taken it.
   */
  readonly focusAfterDismiss?: (opener: HTMLElement | null) => void;
  /** Takes the focus when the dialog opens; without it, the first control does. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

export function Modal({
  open,
  title,
  description,
  warning,
  onDismiss,
  locked = false,
  focusAfterDismiss,
  initialFocus,
  children,
}: ModalProps) {
  const opener = useRef<HTMLElement | null>(null);
  const dismissed = useRef<ModalProps['focusAfterDismiss']>(undefined);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next || locked) return;
        dismissed.current = focusAfterDismiss;
        onDismiss();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-nav/65" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-dialog border border-line bg-sheet p-6 text-body text-ink shadow-dialog"
          onOpenAutoFocus={(event) => {
            dismissed.current = undefined;
            opener.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            if (initialFocus?.current == null) return;
            event.preventDefault();
            initialFocus.current.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (dismissed.current !== undefined) dismissed.current(opener.current);
            // After a confirmation the answer may already have taken the focus.
            else if (document.activeElement === document.body) opener.current?.focus();
            opener.current = null;
          }}
        >
          <Dialog.Title className="text-view-heading">{unbroken(title)}</Dialog.Title>
          <Dialog.Description asChild>
            <div className="flex flex-col gap-3">
              <p className="text-ink2">{unbroken(description)}</p>
              {warning === undefined ? null : <Message tone="warning" title={warning} />}
            </div>
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The buttons of a `Modal`, on the right. The row is only as wide as its buttons, so they grow only
 * once they do not fit beside each other: then each has a line of its own in full width.
 */
export const ModalActions = ({ children }: Readonly<{ children: ReactNode }>) => (
  <div className="flex max-w-full flex-wrap gap-2.5 self-end *:grow">{children}</div>
);

interface ModalProgressProps {
  /** What is happening, announced and not seen, because the button shows it; null while nothing is. */
  readonly words: string | null;
  /** The answer takes long, and the dialog can be closed again. */
  readonly slow: boolean;
}

/** The live region of a dialog that waits for its request. It is there before the request goes out. */
export const ModalProgress = ({ words, slow }: ModalProgressProps) => (
  <p role="status" className={slow ? 'text-ink2' : 'sr-only'}>
    {slow ? 'This is taking longer than usual.' : words}
  </p>
);

/** Dismisses the surrounding `Modal`. In a `locked` one it is shown as unavailable. */
export function ModalCancel({
  children = 'Cancel',
  locked = false,
  ref,
}: Readonly<{ children?: ReactNode; locked?: boolean; ref?: Ref<HTMLButtonElement> }>) {
  return (
    <Dialog.Close asChild>
      <Button ref={ref} variant="outline" aria-disabled={locked ? true : undefined}>
        {children}
      </Button>
    </Dialog.Close>
  );
}
