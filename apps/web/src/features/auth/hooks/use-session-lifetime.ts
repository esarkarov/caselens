import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

import { isUnauthenticated } from '@/shared/api-client';
import { closeEventSources } from '@/shared/sse/open-event-source';
import { PRODUCT_TITLE } from '@/shared/utils/document-title';

import { authKeys, isSignIn } from '../api/auth';
import { createSessionControl } from '../api/create-session-control';
import { announceSignOut, onSignOutElsewhere } from '../api/session-channel';
import { createSessionEnd } from '../api/session-end';
import type { SessionView } from '../models/session-view';
import { leavePage } from '../utils/leave-page';
import { useRestoredPage } from './use-restored-page';

/**
 * Holds one session of the signed-in pages. A `401` from any request, a sign-out here or in
 * another tab, and a page restored for an ended session all run the same clearing.
 */
export function useSessionLifetime() {
  const client = useQueryClient();
  const [view, setView] = useState<SessionView>({ kind: 'shown' });
  const [{ session, owned }] = useState(() => {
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
    return {
      session: ending,
      owned: createSessionControl({
        end: ending.end,
        announceSignOut,
        isSigningOut: () => client.isMutating({ mutationKey: authKeys.signOut() }) > 0,
      }),
    };
  });

  useEffect(() => {
    const stopQueries = client.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return;
      if (event.action.type === 'success') owned.confirm();
      if (event.action.type === 'error' && isUnauthenticated(event.action.error)) {
        owned.control.lost();
      }
    });
    const stopMutations = client.getMutationCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'error') return;
      if (isSignIn(event.mutation.options.mutationKey)) return;
      if (isUnauthenticated(event.action.error)) owned.control.lost();
    });
    const stopListening = onSignOutElsewhere(() => {
      session.end('signed_out');
    });
    return () => {
      stopQueries();
      stopMutations();
      stopListening();
    };
  }, [client, owned, session]);

  useRestoredPage(session, owned, setView);

  return { view, control: owned.control, rememberUser: owned.remember };
}
