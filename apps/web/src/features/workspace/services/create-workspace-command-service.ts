import type { SurfaceStore } from '@caselens/renderer';
import type { QueryClient } from '@tanstack/react-query';

import { sessionActionsQuery } from '@/entities/session';

import { errorOutcome } from '../api/command-error';
import { declineProblem } from '../api/decline-error';
import { declineProposal, requestAction, sendInteraction } from '../api/session-commands';
import { snapshotQuery } from '../api/session-reads';
import { WorkspaceCommandService } from './workspace-command-service';

export const createWorkspaceCommandService = (
  client: QueryClient,
  sessionId: string,
  store: SurfaceStore,
): WorkspaceCommandService =>
  new WorkspaceCommandService({
    requestAction: (body) => requestAction(sessionId, body),
    sendInteraction: (interaction) => sendInteraction(sessionId, interaction),
    storeDecline: (interaction) => declineProposal(sessionId, interaction),
    readActions: () => client.query({ ...sessionActionsQuery(sessionId), staleTime: 0 }),
    readSnapshot: () => client.query({ ...snapshotQuery(sessionId), staleTime: 0 }),
    currentSurface: () => store.get(),
    errorOutcome,
    declineProblem,
    newId: () => globalThis.crypto.randomUUID(),
  });
