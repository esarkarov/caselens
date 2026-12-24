'use client';

import { useEffect, useRef, useState } from 'react';

import { isRequestNotVerified } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { Modal, ModalCancel } from '@/shared/ui/modal';

import { useSignOut } from '../queries';
import { announceSignOut } from '../session-channel';
import { useSessionControl } from './session-boundary';

const problemOf = (error: unknown): string =>
  isRequestNotVerified(error)
    ? 'Not signed out: this page is out of date. Reload the page, then sign out.'
    : 'Not signed out: the server did not confirm it. Try again.';

/** Signs out only once the server confirms it; until then nothing is cleared. */
export function SignOutButton() {
  const { signedOut, hasUnsent } = useSessionControl();
  const signOut = useSignOut(() => {
    announceSignOut();
    signedOut();
  });
  const [asking, setAsking] = useState(false);
  const confirmed = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const pending = signOut.isPending;

  // After a confirmation the dialog leaves focus alone; it goes back once the dialog is gone.
  useEffect(() => {
    if (asking || !confirmed.current) return;
    confirmed.current = false;
    button.current?.focus();
  }, [asking]);

  const send = () => {
    if (!signOut.isPending) signOut.mutate();
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        ref={button}
        variant="outline"
        size="small"
        aria-disabled={pending}
        onClick={() => {
          if (pending) return;
          if (hasUnsent()) setAsking(true);
          else send();
        }}
      >
        {pending ? 'Signing out…' : 'Sign out'}
      </Button>
      {signOut.error ? (
        <p role="alert" className="max-w-xs text-right text-body text-bad">
          {problemOf(signOut.error)}
        </p>
      ) : null}
      <Modal
        open={asking}
        title="Sign out?"
        description="Text you have not sent will be lost."
        onDismiss={() => {
          setAsking(false);
        }}
        focusAfterDismiss={() => {
          button.current?.focus();
        }}
      >
        <div className="flex flex-wrap gap-2">
          {/* First, so that it takes focus: a held Enter key must not sign out. */}
          <ModalCancel>Stay</ModalCancel>
          <Button
            onClick={() => {
              confirmed.current = true;
              setAsking(false);
              send();
            }}
          >
            Sign out
          </Button>
        </div>
      </Modal>
    </div>
  );
}
