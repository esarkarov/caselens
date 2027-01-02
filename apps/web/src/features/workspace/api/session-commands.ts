import {
  ActionResponse,
  StartRunResponse,
  type ActionRequest,
  type Interaction,
} from '@caselens/contracts';

import { httpClient } from '@/shared/api';

export const declineProposal = (sessionId: string, interaction: Interaction) =>
  httpClient.post(
    `/sessions/${encodeURIComponent(sessionId)}/actions/decline`,
    interaction,
    ActionResponse,
  );

export const requestAction = (sessionId: string, body: ActionRequest) =>
  httpClient.post(`/sessions/${encodeURIComponent(sessionId)}/actions`, body, ActionResponse);

export const sendInteraction = (sessionId: string, interaction: Interaction) =>
  httpClient.post(
    `/sessions/${encodeURIComponent(sessionId)}/interactions`,
    interaction,
    StartRunResponse,
  );
