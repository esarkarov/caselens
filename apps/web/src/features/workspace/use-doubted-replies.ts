'use client';

import type { SessionActionsResponse, Surface } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { sessionLogQuery } from './infrastructure/queries';
import { replyDoubt, writtenBefore } from './domain/reply-doubt';

/**
 * The elements of the view whose action was rejected or expired while a reply that is older than
 * the decision can still be sent. The log is read only when there are such an action and a reply.
 * Without it, a rejection that the view shows is still doubted: that card proves the order unless
 * a run has written the reply again.
 */
export function useDoubtedReplies(
  sessionId: string,
  surface: Surface | null,
  known: SessionActionsResponse | undefined,
  answered: ReadonlySet<string>,
): ReadonlySet<string> {
  const { replies, notHappening } = useMemo(
    () => replyDoubt(surface, known, answered),
    [surface, known, answered],
  );
  const { data: log } = useQuery({
    ...sessionLogQuery(
      sessionId,
      surface?.rev ?? 0,
      notHappening.map(({ record }) => record.id),
    ),
    enabled: replies.length > 0 && notHappening.length > 0,
  });
  return useMemo(
    () =>
      new Set(
        notHappening
          .filter((decision) => {
            const older = log == null ? null : writtenBefore(replies, decision, log);
            return older ?? decision.shown;
          })
          .map(({ elementId }) => elementId),
      ),
    [replies, notHappening, log],
  );
}
