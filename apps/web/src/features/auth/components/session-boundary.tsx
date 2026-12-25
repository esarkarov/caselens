'use client';

import { MeResponse } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { useMe } from '@/features/navigation';
import { apiGet, isUnauthenticated } from '@/shared/api-client';
import { PRODUCT_TITLE } from '@/shared/lib/document-title';
import { closeEventSources } from '@/shared/sse/open-event-source';

import { leavePage } from '../leave-page';
import { authKeys, isSignIn } from '../queries';
import { announceSignOut, onSignOutElsewhere } from '../session-channel';
import { createSessionEnd, type SessionEndReason } from '../session-end';

export interface SessionControl {
  /** The server confirmed the sign-out: tell the other tabs, once, and clear this one. */
  readonly signedOut: () => void;
  /**
   * A request answered `401`. While a sign-out waits for its answer this confirms it: the page
   * leaves before a late answer could still tell the other tabs.
   */
  readonly lost: (reason: 'ended' | 'signed_out') => void;
  /** Marks text the person has not sent until the returned function is called. */
  readonly holdUnsent: () => () => void;
  readonly hasUnsent: () => boolean;
}

const OUTSIDE: SessionControl = {
  signedOut: () => undefined,
  lost: () => undefined,
  holdUnsent: () => () => undefined,
  hasUnsent: () => false,
};

const SessionContext = createContext<SessionControl>(OUTSIDE);

export const useSessionControl = (): SessionControl => useContext(SessionContext);

/** While `unsent` is true, a sign-out asks first. */
export function useUnsentWarning(unsent: boolean): void {
  const { holdUnsent } = useSessionControl();
  useEffect(() => (unsent ? holdUnsent() : undefined), [unsent, holdUnsent]);
}

type View =
  | { readonly kind: 'shown' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'unverified' }
  | { readonly kind: 'ended'; readonly reason: SessionEndReason };

const ENDED_WORDS: Readonly<Record<SessionEndReason, string>> = {
  signed_out: 'You are signed out. Opening the sign-in page…',
  ended: 'Your session ended. Opening the sign-in page…',
  user_changed: 'Someone else is signed in now. Loading the page again…',
};

const PAGE = 'mx-auto flex max-w-sm flex-col gap-4 px-4 py-16 text-body text-ink';

/** Unmounted once the session ends, so its query asks nothing afterwards. */
function RememberUser({ onUser }: Readonly<{ onUser: (userId: string) => void }>) {
  const userId = useMe().data?.principal.userId;
  useEffect(() => {
    if (userId !== undefined) onUser(userId);
  }, [userId, onUser]);
  return null;
}

/**
 * Holds the signed-in pages. A `401` from any request, a sign-out here or in another tab, and a
 * page restored from the back-forward cache for an ended session all run the same clearing.
 */
export function SessionBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const client = useQueryClient();
  const [view, setView] = useState<View>({ kind: 'shown' });
  const [{ session, control, known }] = useState(() => {
    const unsent = new Set<symbol>();
    const user: { id: string | null; remember: (userId: string) => void } = {
      id: null,
      remember: (userId) => {
        user.id = userId;
      },
    };
    const ending = createSessionEnd({
      client,
      closeStreams: closeEventSources,
      hide: (reason) => {
        document.title = PRODUCT_TITLE;
        flushSync(() => {
          setView({ kind: 'ended', reason });
        });
      },
      leave: leavePage,
    });
    let told = false;
    const value: SessionControl = {
      signedOut: () => {
        if (!told) announceSignOut();
        told = true;
        ending.end('signed_out');
      },
      lost: (reason) => {
        if (client.isMutating({ mutationKey: authKeys.signOut() }) > 0) value.signedOut();
        else ending.end(reason);
      },
      holdUnsent: () => {
        const held = Symbol('unsent');
        unsent.add(held);
        return () => {
          unsent.delete(held);
        };
      },
      hasUnsent: () => unsent.size > 0,
    };
    return { session: ending, control: value, known: user };
  });

  useEffect(() => {
    let answered = false;
    const lost = () => {
      control.lost(answered ? 'ended' : 'signed_out');
    };
    const stopQueries = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'success') answered = true;
      if (event.action.type === 'error' && isUnauthenticated(event.action.error)) lost();
    });
    const stopMutations = client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      if (isSignIn(event.mutation.options.mutationKey)) return;
      if (isUnauthenticated(event.action.error)) lost();
    });
    const stopListening = onSignOutElsewhere(() => {
      session.end('signed_out');
    });
    return () => {
      stopQueries();
      stopMutations();
      stopListening();
    };
  }, [client, control, session]);

  useEffect(() => {
    const settle = (next: View) => {
      setView((current) => (current.kind === 'ended' ? current : next));
    };
    const recheck = async () => {
      flushSync(() => {
        settle({ kind: 'checking' });
      });
      try {
        const answer = await apiGet('/me', MeResponse);
        if (answer.principal.userId === known.id) settle({ kind: 'shown' });
        else session.end('user_changed');
      } catch (error) {
        if (isUnauthenticated(error)) control.lost('ended');
        else settle({ kind: 'unverified' });
      }
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted && !session.hasEnded()) void recheck();
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pageshow', onShow);
    };
  }, [control, known, session]);

  if (view.kind === 'ended') {
    return (
      <main id="content" tabIndex={-1} className={`${PAGE} outline-none`}>
        <p role="status">{ENDED_WORDS[view.reason]}</p>
      </main>
    );
  }

  return (
    <SessionContext value={control}>
      <RememberUser onUser={known.remember} />
      {view.kind === 'checking' ? (
        <main className={PAGE}>
          <p role="status">Checking your session…</p>
        </main>
      ) : null}
      {view.kind === 'unverified' ? (
        <main className={PAGE}>
          <p role="alert">Could not check your session. Reload the page.</p>
        </main>
      ) : null}
      <div hidden={view.kind !== 'shown'}>{children}</div>
    </SessionContext>
  );
}
