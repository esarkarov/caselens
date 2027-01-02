import { SessionSnapshot, type LogEntry, type LogResponse } from '@caselens/contracts';
import { queryOptions } from '@tanstack/react-query';

import { readLogPage } from '@/entities/session';
import { httpClient } from '@/shared/api';

export const workspaceKeys = {
  snapshot: (sessionId: string) => ['workspace', 'snapshot', sessionId] as const,
  log: (sessionId: string, rev: number, decided: readonly string[]) =>
    ['workspace', 'log', sessionId, rev, decided] as const,
};

export const snapshotQuery = (sessionId: string) =>
  queryOptions({
    queryKey: workspaceKeys.snapshot(sessionId),
    queryFn: ({ signal }) =>
      httpClient.get(`/sessions/${encodeURIComponent(sessionId)}/snapshot`, SessionSnapshot, {
        signal,
      }),
  });

const MAX_LOG_PAGES = 20;

/** Every event of the session in order, or null when there are more than are read here. */
async function readLog(sessionId: string, signal: AbortSignal): Promise<LogEntry[] | null> {
  const entries: LogEntry[] = [];
  let after: number | null = 0;
  for (let page = 0; page < MAX_LOG_PAGES; page += 1) {
    const answer: LogResponse = await readLogPage(sessionId, after, signal);
    entries.push(...answer.entries);
    after = answer.nextAfter;
    if (after === null) return entries;
  }
  return null;
}

/** The log as it is once the view has `rev` and the `decided` actions are settled. */
export const sessionLogQuery = (sessionId: string, rev: number, decided: readonly string[]) =>
  queryOptions({
    queryKey: workspaceKeys.log(sessionId, rev, decided),
    queryFn: ({ signal }) => readLog(sessionId, signal),
    staleTime: Infinity,
  });
