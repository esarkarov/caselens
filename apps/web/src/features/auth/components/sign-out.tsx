'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { ApiError, isRequestNotVerified } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { Message } from '@/shared/ui/message';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';
import { resultNotKnown, titleAndDetail } from '@/shared/utils/title-and-detail';

import { useSessionControl } from '../hooks/use-session-control';
import { useSignOut } from '../hooks/use-sign-out';

/** Only a refusal proves that the session goes on; after anything else it may have ended. */
const isRefusal = (error: unknown): boolean =>
  error instanceof ApiError && error.status >= 400 && error.status < 500;

const refusalWords = (error: unknown): string =>
  isRequestNotVerified(error)
    ? 'Not signed out: this page is out of date. Reload the page, then sign out.'
    : 'Not signed out: the server refused it. Try again.';

const SignOutProblem = ({ error }: Readonly<{ error: unknown }>) => {
  const refused = isRefusal(error);
  return (
    <Message
      tone={refused ? 'problem' : 'warning'}
      {...(refused
        ? titleAndDetail(refusalWords(error))
        : resultNotKnown('The server did not confirm that you are signed out. Try again.'))}
      live={{ role: 'alert' }}
    />
  );
};

export interface SignOutRequest {
  /**
   * Asks, and signs out after "Sign out". The question names unsent text if there is some. Focus
   * goes back to `opener` after "Stay", or to `fallback` when the opener is gone, as when the
   * drawer has closed.
   */
  readonly request: (opener: HTMLElement | null, fallback?: HTMLElement | null) => void;
}

const SignOutContext = createContext<SignOutRequest>({ request: () => undefined });

export const useSignOutRequest = (): SignOutRequest => useContext(SignOutContext);

const giveFocus = (targets: readonly (HTMLElement | null)[]) => {
  for (const target of targets) {
    if (!target?.isConnected) continue;
    target.focus();
    if (document.activeElement === target) return;
  }
};

const SLOW_AFTER_MS = 10_000;

/** Whether the request that started at `submittedAt` still has no answer after a while. */
function useIsSlow(pending: boolean, submittedAt: number): boolean {
  const [slowSince, setSlowSince] = useState<number | null>(null);
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => {
      setSlowSince(submittedAt);
    }, SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [pending, submittedAt]);
  return pending && slowSince === submittedAt;
}

/**
 * Signs out only once the server confirms it; until then nothing is cleared. The dialog stays open
 * for the waiting and for a problem, and goes with the page when the session ends. When the answer
 * is slow the person may close it: the request runs on, and a late confirmation still signs out.
 */
export function SignOutProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { signedOut, hasUnsent } = useSessionControl();
  const signOut = useSignOut(signedOut);
  const [asking, setAsking] = useState(false);
  const [losesText, setLosesText] = useState(false);
  const focusTargets = useRef<readonly (HTMLElement | null)[]>([]);
  const sent = useRef(false);
  const slow = useIsSlow(signOut.isPending, signOut.submittedAt);
  const locked = signOut.isPending && !slow;

  const send = () => {
    // A second fast click comes before the button shows that the first one is on its way.
    if (sent.current) return;
    sent.current = true;
    signOut.mutate(undefined, {
      onError: () => {
        sent.current = false;
      },
    });
  };

  const control: SignOutRequest = {
    request: (opener, fallback = null) => {
      focusTargets.current = [opener, fallback];
      setLosesText(hasUnsent());
      // An earlier problem is not said again; a request that still runs is kept.
      if (!sent.current) signOut.reset();
      setAsking(true);
    },
  };

  return (
    <SignOutContext value={control}>
      {children}
      <Modal
        open={asking}
        title="Sign out?"
        description="You will be signed out in every tab of this browser."
        warning={losesText ? 'Text you have not sent will be lost.' : undefined}
        locked={locked}
        onDismiss={() => {
          setAsking(false);
        }}
        focusAfterDismiss={() => {
          giveFocus(focusTargets.current);
        }}
      >
        <p role="status" className={slow ? 'text-ink2' : 'sr-only'}>
          {slow ? 'This is taking longer than usual.' : signOut.isPending ? 'Signing out…' : null}
        </p>
        {signOut.error ? <SignOutProblem error={signOut.error} /> : null}
        <ModalActions>
          {/* First, so that it takes focus: a held Enter key must not sign out. */}
          <ModalCancel locked={locked}>Stay</ModalCancel>
          <Button pending={signOut.isPending} pendingWords="Signing out…" onClick={send}>
            {signOut.error ? 'Try again' : 'Sign out'}
          </Button>
        </ModalActions>
      </Modal>
    </SignOutContext>
  );
}
