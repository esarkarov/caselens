'use client';

import { Dialog } from 'radix-ui';
import { useRef, type ReactNode, type Ref, type RefObject } from 'react';

import { Button } from '@/shared/ui/button';
import { unbroken } from '@/shared/ui/unbroken';

export interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  /** Escape, a click outside or the cancel button; a confirmed dialog closes through `open`. */
  readonly onDismiss: () => void;
  /** Places focus after a dismissal; without it, and after a confirmation, the caller does. */
  readonly focusAfterDismiss?: (opener: HTMLElement | null) => void;
  /** Takes the focus when the dialog opens; without it, the first control does. */
  readonly initialFocus?: RefObject<HTMLElement | null>;
  readonly children: ReactNode;
}

export function Modal({
  open,
  title,
  description,
  onDismiss,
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
        if (next) return;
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
            dismissed.current?.(opener.current);
            opener.current = null;
          }}
        >
          <Dialog.Title className="text-view-heading">{unbroken(title)}</Dialog.Title>
          <Dialog.Description className="text-ink2">{unbroken(description)}</Dialog.Description>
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

/** Dismisses the surrounding `Modal`. */
export function ModalCancel({
  children = 'Cancel',
  ref,
}: Readonly<{ children?: ReactNode; ref?: Ref<HTMLButtonElement> }>) {
  return (
    <Dialog.Close asChild>
      <Button ref={ref} variant="outline">
        {children}
      </Button>
    </Dialog.Close>
  );
}
