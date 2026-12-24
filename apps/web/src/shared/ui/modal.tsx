'use client';

import { Dialog } from 'radix-ui';
import { useRef, type ReactNode } from 'react';

import { Button } from '@/shared/ui/button';

export interface ModalProps {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  /** Escape, a click outside or the cancel button; a confirmed dialog closes through `open`. */
  readonly onDismiss: () => void;
  /** Places focus after a dismissal; without it, and after a confirmation, the caller does. */
  readonly focusAfterDismiss?: (opener: HTMLElement | null) => void;
  readonly children: ReactNode;
}

export function Modal({
  open,
  title,
  description,
  onDismiss,
  focusAfterDismiss,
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
        <Dialog.Overlay className="fixed inset-0 bg-nav/65" />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 flex w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-dialog border border-line bg-sheet p-6 text-body text-ink shadow-dialog"
          onOpenAutoFocus={() => {
            dismissed.current = undefined;
            opener.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            dismissed.current?.(opener.current);
            opener.current = null;
          }}
        >
          <Dialog.Title className="text-view-heading">{title}</Dialog.Title>
          <Dialog.Description className="text-ink2">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Dismisses the surrounding `Modal`. */
export function ModalCancel({ children = 'Cancel' }: Readonly<{ children?: ReactNode }>) {
  return (
    <Dialog.Close asChild>
      <Button variant="outline">{children}</Button>
    </Dialog.Close>
  );
}
