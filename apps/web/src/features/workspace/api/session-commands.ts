import {
  ActionResponse,
  StartRunResponse,
  type ActionRequest,
  type Interaction,
} from '@caselens/contracts';

import { apiSend } from '@/shared/api-client';

export const declineProposal = (sessionId: string, interaction: Interaction) =>
  apiSend(
    'POST',
    `/sessions/${encodeURIComponent(sessionId)}/actions/decline`,
    interaction,
    ActionResponse,
  );

export const requestAction = (sessionId: string, body: ActionRequest) =>
  apiSend('POST', `/sessions/${encodeURIComponent(sessionId)}/actions`, body, ActionResponse);

export const sendInteraction = (sessionId: string, interaction: Interaction) =>
  apiSend(
    'POST',
    `/sessions/${encodeURIComponent(sessionId)}/interactions`,
    interaction,
    StartRunResponse,
  );
