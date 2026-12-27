import {
  ListAuditResponse,
  LogResponse,
  SessionSnapshot,
  type AuditEntry,
} from '@caselens/contracts';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import { apiGet } from '@/shared/api-client';

const LOG_PAGE = 200;
const AUDIT_PAGE = 100;
const ORGANIZATION_PAGE = 25;
const MAX_CASE_AUDIT_PAGES = 20;

/** What `GET /audit` filters by; an absent key does not filter. */
export interface AuditFilter {
  readonly type?: string;
  readonly actor?: string;
  readonly sessionId?: string;
  readonly from?: string;
  readonly to?: string;
}

export const auditKeys = {
  log: (sessionId: string) => ['audit', 'log', sessionId] as const,
  session: (sessionId: string) => ['audit', 'session', sessionId] as const,
  messages: (sessionId: string) => ['audit', 'messages', sessionId] as const,
  organization: (filter: AuditFilter) => ['audit', 'organization', filter] as const,
};

export const logQuery = (sessionId: string) =>
  infiniteQueryOptions({
    queryKey: auditKeys.log(sessionId),
    queryFn: ({ pageParam, signal }) =>
      apiGet(
        `/sessions/${encodeURIComponent(sessionId)}/log?after=${String(pageParam)}&limit=${String(LOG_PAGE)}`,
        LogResponse,
        { signal },
      ),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextAfter,
    staleTime: 0,
  });

/**
 * The last messages of a case, for the question of each run. Its own key: the workspace starts
 * from its cached snapshot, which this read must not make look fresh.
 */
export const messagesQuery = (sessionId: string) =>
  queryOptions({
    queryKey: auditKeys.messages(sessionId),
    queryFn: async ({ signal }) =>
      (
        await apiGet(`/sessions/${encodeURIComponent(sessionId)}/snapshot`, SessionSnapshot, {
          signal,
        })
      ).messages,
    staleTime: 0,
  });

export interface CaseAudit {
  /** Newest first. */
  readonly items: readonly AuditEntry[];
  /** False when the case has more entries than are read here. */
  readonly complete: boolean;
}

async function readCaseAudit(sessionId: string, signal: AbortSignal): Promise<CaseAudit> {
  const items: AuditEntry[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_CASE_AUDIT_PAGES; page += 1) {
    const search = new URLSearchParams({
      limit: String(AUDIT_PAGE),
      ...(cursor === null ? {} : { cursor }),
    });
    const answer: ListAuditResponse = await apiGet(
      `/sessions/${encodeURIComponent(sessionId)}/audit?${search.toString()}`,
      ListAuditResponse,
      { signal },
    );
    items.push(...answer.items);
    cursor = answer.nextCursor;
    if (cursor === null) return { items, complete: true };
  }
  return { items, complete: false };
}

/** Every audit entry of a case: the timeline needs them all to say who acted. */
export const caseAuditQuery = (sessionId: string) =>
  queryOptions({
    queryKey: auditKeys.session(sessionId),
    queryFn: ({ signal }) => readCaseAudit(sessionId, signal),
    staleTime: 0,
  });

export const organizationAuditQuery = (filter: AuditFilter) =>
  infiniteQueryOptions({
    queryKey: auditKeys.organization(filter),
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams({
        limit: String(ORGANIZATION_PAGE),
        ...filter,
        ...(pageParam === null ? {} : { cursor: pageParam }),
      });
      return apiGet(`/audit?${search.toString()}`, ListAuditResponse, { signal });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    staleTime: 0,
  });
