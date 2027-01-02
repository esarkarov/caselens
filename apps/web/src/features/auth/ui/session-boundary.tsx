'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import { Message } from '@/shared/ui/message';

import { SessionContext } from '../hooks/use-session-control';
import { useSessionLifetime } from '../hooks/use-session-lifetime';
import type { SessionEndReason } from '../models/session-end-reason';

const ENDED_WORDS: Readonly<Record<SessionEndReason, string>> = {
  signed_out: 'You are signed out. Opening the sign-in page…',
  ended: 'Your session ended. Opening the sign-in page…',
  not_signed_in: 'Opening the sign-in page…',
  user_changed: 'Someone else is signed in now. Loading the page again…',
};

const PAGE = 'mx-auto flex max-w-sm flex-col gap-4 px-4 py-16 text-body text-ink';

/** Unmounted once the session ends, so its query asks nothing afterwards. */
function RememberUser({ onUser }: Readonly<{ onUser: (userId: string) => void }>) {
  const userId = useQuery(meQuery()).data?.principal.userId;
  useEffect(() => {
    if (userId !== undefined) onUser(userId);
  }, [userId, onUser]);
  return null;
}

/** Shows the signed-in pages while their session lasts, and its own words once it does not. */
export function SessionBoundary({ children }: Readonly<{ children: ReactNode }>) {
  const { view, control, rememberUser } = useSessionLifetime();

  if (view.kind === 'ended') {
    return (
      <main id="content" tabIndex={-1} className={`${PAGE} outline-none`}>
        <Message tone="sending" title={ENDED_WORDS[view.reason]} live={{ role: 'status' }} />
      </main>
    );
  }

  return (
    <SessionContext value={control}>
      <RememberUser onUser={rememberUser} />
      {view.kind === 'checking' ? (
        <main className={PAGE}>
          <Message tone="sending" title="Checking your session…" live={{ role: 'status' }} />
        </main>
      ) : null}
      {view.kind === 'unverified' ? (
        <main className={PAGE}>
          <Message
            tone="problem"
            title="Could not check your session."
            detail="Reload the page."
            live={{ role: 'alert' }}
          />
        </main>
      ) : null}
      <div hidden={view.kind !== 'shown'}>{children}</div>
    </SessionContext>
  );
}
