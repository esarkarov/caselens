import { useEffect, type Dispatch, type SetStateAction } from 'react';
import { flushSync } from 'react-dom';

import { readMe } from '@/entities/person';
import { isUnauthenticated } from '@/shared/api-client';

import type { OwnedSessionControl } from '../api/create-session-control';
import type { SessionEnd } from '../api/session-end';
import type { SessionView } from '../models/session-view';

/**
 * Hides a page that comes back from the back-forward cache, and shows it again only once the
 * server names the same person.
 */
export function useRestoredPage(
  session: SessionEnd,
  owned: OwnedSessionControl,
  setView: Dispatch<SetStateAction<SessionView>>,
): void {
  useEffect(() => {
    const settle = (next: SessionView) => {
      setView((current) => (current.kind === 'ended' ? current : next));
    };
    const recheck = async () => {
      flushSync(() => {
        settle({ kind: 'checking' });
      });
      try {
        const answer = await readMe();
        if (owned.isSameUser(answer.principal.userId)) settle({ kind: 'shown' });
        else session.end('user_changed');
      } catch (error) {
        if (isUnauthenticated(error)) owned.control.lost();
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
  }, [owned, session, setView]);
}
