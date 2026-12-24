import { SessionSnapshot, type Principal } from '@caselens/contracts';
import type { Database } from '@caselens/db';

import type { EventsService } from '../events';
import type { RunsService } from '../runs';
import type { SessionsService } from '../sessions';
import type { SurfacesService } from '../surfaces';

export interface SnapshotsDeps {
  sessions: Pick<SessionsService, 'getVisibleSession' | 'getSessionForOrg'>;
  surfaces: Pick<SurfacesService, 'getCurrent'>;
  runs: Pick<RunsService, 'readCurrentRun' | 'listMessages'>;
  events: Pick<EventsService, 'latestRunId' | 'listRunActivity' | 'currentSurfaceOrigin'>;
}

export function createSnapshotsService(db: Database, deps: SnapshotsDeps) {
  return {
    async read(principal: Principal, sessionId: string): Promise<SessionSnapshot> {
      const { organizationId } = principal;
      await deps.sessions.getVisibleSession(principal, sessionId);
      return db.transaction(
        async (tx) => {
          const session = await deps.sessions.getSessionForOrg(organizationId, sessionId, tx);
          const surface = await deps.surfaces.getCurrent(organizationId, sessionId, tx);
          const surfaceOrigin =
            surface === null
              ? null
              : ((await deps.events.currentSurfaceOrigin(tx, organizationId, sessionId)) ??
                'unknown');
          const latestRunId = await deps.events.latestRunId(tx, organizationId, sessionId);
          const run = await deps.runs.readCurrentRun(tx, organizationId, sessionId, latestRunId);
          const messages = await deps.runs.listMessages(tx, organizationId, sessionId);
          const activity = run
            ? await deps.events.listRunActivity(tx, organizationId, sessionId, run.id)
            : [];
          return SessionSnapshot.parse({
            seq: session.lastSeq,
            session,
            surface,
            surfaceOrigin,
            messages,
            run,
            activity,
          });
        },
        { isolationLevel: 'repeatable read', accessMode: 'read only' },
      );
    },
  };
}

export type SnapshotsService = ReturnType<typeof createSnapshotsService>;
