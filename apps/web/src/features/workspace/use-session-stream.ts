'use client';

import type { SessionSnapshot } from '@caselens/contracts';
import { createSessionSequencer, createSurfaceStore } from '@caselens/renderer';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

import { actionKeys } from '@/entities/session';
import { ApiContractError, ApiError } from '@/shared/api-client';
import { openEventSource } from '@/shared/sse/open-event-source';

import { snapshotQuery, workspaceKeys } from './infrastructure/queries';
import { trackRunEvents } from './application/run-events';
import { createSessionStream, type SessionStreamDeps } from './application/session-stream';
import { trackSurfaceOrigin } from './application/surface-origin';

const classify: SessionStreamDeps['classify'] = (error) => {
  if (error instanceof ApiContractError) return 'unavailable';
  if (!(error instanceof ApiError)) return 'retry';
  if (error.status === 401) return 'signed_out';
  return error.status === 403 || error.status === 404 ? 'unavailable' : 'retry';
};

/**
 * The live view of one session: the surface store and who made it, the applied run state and the
 * connection.
 * `snapshot` is the latest query result; the first one seeds the view.
 */
export function useSessionStream(sessionId: string, snapshot: SessionSnapshot) {
  const client = useQueryClient();
  const [first] = useState(snapshot);
  const [{ store, origins, history, sequencer, stream }] = useState(() => {
    const tracking = trackSurfaceOrigin(createSurfaceStore());
    const tracked = trackRunEvents();
    const applied = tracked.follow(
      tracking.follow(createSessionSequencer({ store: tracking.store })),
    );
    return {
      store: tracking.store,
      origins: tracking,
      history: tracked,
      sequencer: applied,
      stream: createSessionStream({
        sequencer: applied,
        open: (after) =>
          openEventSource(
            `/sessions/${encodeURIComponent(sessionId)}/events?after=${String(after)}`,
          ),
        // Also refreshes the cached snapshot, which is where messages come from. A request
        // already in flight may predate what the stream has seen, so it is not joined.
        loadSnapshot: async () => {
          await client.cancelQueries({ queryKey: workspaceKeys.snapshot(sessionId) });
          return client.query({ ...snapshotQuery(sessionId), staleTime: 0 });
        },
        classify,
        onEvent: (event) => {
          // A patch can be a rejected proposal, which has no event of its own.
          if (
            event.type === 'action.result' ||
            event.type === 'approval.updated' ||
            event.type === 'surface.patch'
          ) {
            void client.invalidateQueries({ queryKey: actionKeys.session(sessionId) });
          }
        },
      }),
    };
  });

  useEffect(() => {
    stream.start(first);
    return () => {
      stream.stop();
    };
  }, [stream, first]);

  useEffect(() => {
    stream.observe(snapshot);
  }, [stream, snapshot]);

  const session = useSyncExternalStore(sequencer.subscribe, sequencer.get, sequencer.get);
  const status = useSyncExternalStore(stream.subscribe, stream.getStatus, stream.getStatus);
  const surfaceOrigin = useSyncExternalStore(origins.subscribe, origins.get, origins.get);
  const runEvents = useSyncExternalStore(history.subscribe, history.get, history.get);

  /**
   * Call after a command: refreshes the messages and follows whatever the command started.
   * `runStarted` says that the server accepted a run.
   */
  const commanded = useCallback(
    (runStarted = false) => {
      void client.invalidateQueries({ queryKey: workspaceKeys.snapshot(sessionId) });
      stream.follow({ runStarted });
    },
    [client, sessionId, stream],
  );

  return { store, session, surfaceOrigin, runEvents, status, commanded };
}
