'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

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

export interface SignOutRequest {
  readonly pending: boolean;
  /**
   * Signs out, asking first when there is unsent text. Focus goes back to `opener` after "Stay" and
   * after a failure, or to `fallback` when the opener is gone, as when the drawer has closed.
   */
  readonly request: (opener: HTMLElement | null, fallback?: HTMLElement | null) => void;
}

const SignOutContext = createContext<SignOutRequest>({
  pending: false,
  request: () => undefined,
});

export const useSignOutRequest = (): SignOutRequest => useContext(SignOutContext);

const giveFocus = (targets: readonly (HTMLElement | null)[]) => {
  for (const target of targets) {
    if (!target?.isConnected) continue;
    target.focus();
    if (document.activeElement === target) return;
  }
};

/**
 * Signs out only once the server confirms it; until then nothing is cleared. The menu that asks
 * for it closes at once, so the waiting and a failure show here, outside it, at every width.
 */
export function SignOutProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { signedOut, hasUnsent } = useSessionControl();
  const signOut = useSignOut(() => {
    announceSignOut();
    signedOut();
  });
  const [asking, setAsking] = useState(false);
  const focusTargets = useRef<readonly (HTMLElement | null)[]>([]);
  const confirmed = useRef(false);
  const failed = signOut.error !== null;

  const focusBack = () => {
    giveFocus(focusTargets.current);
  };

  // After a confirmation the dialog leaves focus alone; it goes back once the dialog is gone.
  useEffect(() => {
    if (asking || !confirmed.current) return;
    confirmed.current = false;
    giveFocus(focusTargets.current);
  }, [asking]);

  useEffect(() => {
    if (failed) giveFocus(focusTargets.current);
  }, [failed]);

  const send = () => {
    if (!signOut.isPending) signOut.mutate();
  };

  const control: SignOutRequest = {
    pending: signOut.isPending,
    request: (opener, fallback = null) => {
      if (signOut.isPending) return;
      focusTargets.current = [opener, fallback];
      if (hasUnsent()) setAsking(true);
      else send();
    },
  };

  return (
    <SignOutContext value={control}>
      {children}
      <div className="pointer-events-none fixed inset-x-4.5 bottom-4.5 z-50 flex justify-end lg:left-auto lg:right-10">
        <div className="flex max-w-sm flex-col gap-2">
          <div role="status">
            {signOut.isPending ? (
              <p className="pointer-events-auto rounded-dialog border border-line bg-sheet px-4 py-3 text-body font-semibold text-ink shadow-dialog">
                Signing out…
              </p>
            ) : null}
          </div>
          {signOut.error ? (
            <div className="pointer-events-auto flex flex-col items-start gap-2 rounded-dialog border border-bad bg-sheet px-4 py-3 shadow-dialog">
              <p role="alert" className="text-body text-bad">
                {problemOf(signOut.error)}
              </p>
              <Button
                variant="outline"
                size="small"
                onClick={() => {
                  signOut.reset();
                  focusBack();
                }}
              >
                Dismiss
              </Button>
            </div>
          ) : null}
        </div>
      </div>
      <Modal
        open={asking}
        title="Sign out?"
        description="Text you have not sent will be lost."
        onDismiss={() => {
          setAsking(false);
        }}
        focusAfterDismiss={focusBack}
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
    </SignOutContext>
  );
}
