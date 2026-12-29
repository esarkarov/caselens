'use client';

import { MeResponse } from '@caselens/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { useMe } from '@/entities/person';
import { apiGet, isUnauthenticated } from '@/shared/api-client';
import { closeEventSources } from '@/shared/sse/open-event-source';
import { PRODUCT_TITLE } from '@/shared/utils/document-title';

import { authKeys, isSignIn } from '../api/auth';
import { announceSignOut, onSignOutElsewhere } from '../api/session-channel';
import { createSessionEnd } from '../api/session-end';
import { SessionContext, type SessionControl } from '../hooks/use-session-control';
import type { SessionEndReason } from '../models/session-end-reason';
import { leavePage } from '../utils/leave-page';

type View =
  | { readonly kind: 'shown' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'unverified' }
  | { readonly kind: 'ended'; readonly reason: SessionEndReason };

const ENDED_WORDS: Readonly<Record<SessionEndReason, string>> = {
  signed_out: 'You are signed out. Opening the sign-in page…',
  ended: 'Your session ended. Opening the sign-in page…',
  not_signed_in: 'Opening the sign-in page…',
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
    let confirmed = false;
    const user: { id: string | null; confirm: () => void; remember: (userId: string) => void } = {
      id: null,
      confirm: () => {
        confirmed = true;
      },
      remember: (userId) => {
        user.id = userId;
        confirmed = true;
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
      lost: () => {
        if (client.isMutating({ mutationKey: authKeys.signOut() }) > 0) value.signedOut();
        else ending.end(confirmed ? 'ended' : 'not_signed_in');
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
    const stopQueries = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'success') known.confirm();
      if (event.action.type === 'error' && isUnauthenticated(event.action.error)) control.lost();
    });
    const stopMutations = client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      if (isSignIn(event.mutation.options.mutationKey)) return;
      if (isUnauthenticated(event.action.error)) control.lost();
    });
    const stopListening = onSignOutElsewhere(() => {
      session.end('signed_out');
    });
    return () => {
      stopQueries();
      stopMutations();
      stopListening();
    };
  }, [client, control, known, session]);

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
        if (isUnauthenticated(error)) control.lost();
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
