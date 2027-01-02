import { RunResponse, StartRunResponse, type StartRunRequest } from '@caselens/contracts';

import { httpClient } from '@/shared/api';

export const startRun = (sessionId: string, body: StartRunRequest) =>
  httpClient.post(`/sessions/${encodeURIComponent(sessionId)}/messages`, body, StartRunResponse);

export const cancelRun = (runId: string) =>
  httpClient.post(`/runs/${encodeURIComponent(runId)}/cancel`, undefined, RunResponse);

export const retryRun = (runId: string) =>
  httpClient.post(`/runs/${encodeURIComponent(runId)}/retry`, undefined, RunResponse);
