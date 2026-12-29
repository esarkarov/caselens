import { RunResponse, StartRunResponse, type StartRunRequest } from '@caselens/contracts';

import { apiSend } from '@/shared/api-client';

export const startRun = (sessionId: string, body: StartRunRequest) =>
  apiSend('POST', `/sessions/${encodeURIComponent(sessionId)}/messages`, body, StartRunResponse);

export const cancelRun = (runId: string) =>
  apiSend('POST', `/runs/${encodeURIComponent(runId)}/cancel`, undefined, RunResponse);

export const retryRun = (runId: string) =>
  apiSend('POST', `/runs/${encodeURIComponent(runId)}/retry`, undefined, RunResponse);
