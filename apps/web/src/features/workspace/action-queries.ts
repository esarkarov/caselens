import {
  ActionResponse,
  SessionActionsResponse,
  type ActionRequest,
  type ActionStatus,
} from '@caselens/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';

import { apiGet, apiSend } from '@/shared/api-client';

export const POLL_INTERVAL_MS = 5000;

const IN_PROGRESS: ReadonlySet<ActionStatus> = new Set(['executing', 'pending_approval']);

export const actionKeys = {
  session: (sessionId: string) => ['workspace', 'actions', sessionId] as const,
};

export const isInProgress = (status: ActionStatus): boolean => IN_PROGRESS.has(status);

/** Polls only while a request of the session is still executing or waiting for approval. */
export const pollInterval = (data: SessionActionsResponse | undefined): number | false =>
  data?.actions.some((action) => isInProgress(action.status)) === true ? POLL_INTERVAL_MS : false;

export const sessionActionsQuery = (sessionId: string) =>
  queryOptions({
    queryKey: actionKeys.session(sessionId),
    queryFn: ({ signal }) =>
      apiGet(`/sessions/${encodeURIComponent(sessionId)}/actions`, SessionActionsResponse, {
        signal,
      }),
  });

export const useSessionActions = (sessionId: string) =>
  useQuery({
    ...sessionActionsQuery(sessionId),
    refetchInterval: (query) => pollInterval(query.state.data),
  });

export const requestAction = (sessionId: string, body: ActionRequest) =>
  apiSend('POST', `/sessions/${encodeURIComponent(sessionId)}/actions`, body, ActionResponse);
