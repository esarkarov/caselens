'use client';

import type { ActionRecord } from '@caselens/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useRef } from 'react';

import { CaseBreadcrumb, caseQuery } from '@/entities/case';
import { sessionActionsQuery, sessionQuery } from '@/entities/session';
import { ApiError } from '@/shared/api-client';
import { usePageReference } from '@/shared/hooks/use-page-reference';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { PAGE_FRAME } from '@/shared/ui/page-frame';
import { RequestProblem } from '@/shared/ui/request-problem';
import { unbroken } from '@/shared/ui/unbroken';

import { caseAuditQuery, logQuery, messagesQuery } from '../api/audit';
import { buildTimeline } from '../utils/case-timeline';
import { AuditEntries } from './audit-entries';
import { Replay } from './replay';

const NO_RECORDS: readonly ActionRecord[] = [];

function Problem({ error }: Readonly<{ error: unknown }>) {
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 403) {
    return (
      <p role="alert" className="text-body">
        The log of a case is not available for your role. Agents read it for the cases they can see,
        and managers for every case.
      </p>
    );
  }
  if (status === 404) {
    return (
      <p role="alert" className="text-body">
        This case does not exist, or you cannot see it.
      </p>
    );
  }
  return <RequestProblem error={error} />;
}

function SessionLog({ sessionId }: Readonly<{ sessionId: string }>) {
  const log = useInfiniteQuery(logQuery(sessionId));
  const audit = useQuery(caseAuditQuery(sessionId));
  const recorded = useQuery(sessionActionsQuery(sessionId));
  const messages = useQuery(messagesQuery(sessionId));
  const more = useRef<HTMLParagraphElement>(null);

  const entries = useMemo(() => log.data?.pages.flatMap((page) => page.entries) ?? [], [log.data]);
  const complete = !log.hasNextPage;
  const steps = useMemo(
    () =>
      buildTimeline({
        entries,
        complete,
        audit: audit.data?.items ?? [],
        actions: recorded.data?.actions ?? [],
      }),
    [entries, complete, audit.data, recorded.data],
  );
  const known = useMemo(
    () => [...(recorded.data?.actions ?? []), ...(recorded.data?.offers ?? [])],
    [recorded.data],
  );

  const failed = (log.data ? null : log.error) ?? (audit.data ? null : audit.error);
  if (failed) return <Problem error={failed} />;
  const unread = recorded.data ? null : recorded.error;
  if (!log.data || !audit.data || (!recorded.data && !unread) || messages.isPending) {
    return <p className="text-body text-ink2">Loading the log…</p>;
  }

  const loadMore = async () => {
    const result = await log.fetchNextPage();
    if (!result.isError && !result.hasNextPage) more.current?.focus();
  };

  return (
    <>
      {unread ? (
        <p role="alert" className="text-body">
          The summaries of the requested actions could not be loaded, so they are named by their
          kind only.
        </p>
      ) : null}
      {audit.data.complete ? null : (
        <p role="alert" className="text-body">
          This case has more audit entries than are shown here, so the oldest steps may not name who
          acted.
        </p>
      )}
      {steps.length === 0 ? (
        <p className="text-body text-ink2">Nothing has happened in this case yet.</p>
      ) : (
        <>
          <Replay
            sessionId={sessionId}
            entries={entries}
            complete={complete}
            steps={steps}
            actions={known}
            records={recorded.data?.actions ?? NO_RECORDS}
            messages={messages.data ?? null}
          />
          <p
            ref={more}
            tabIndex={-1}
            role="status"
            aria-label="Log"
            className={`text-body text-ink2 ${FOCUS_RING_ANY}`}
          >
            {complete
              ? 'The whole log is loaded.'
              : 'The log goes on. Load the next part to replay it.'}
          </p>
          {log.isFetchNextPageError ? (
            <p role="alert" className="text-body">
              The next part of the log could not be loaded.
            </p>
          ) : null}
          {complete ? null : (
            <Button
              variant="outline"
              className="self-start"
              aria-disabled={log.isFetchingNextPage}
              onClick={() => {
                if (!log.isFetchingNextPage) void loadMore();
              }}
            >
              Load more of the log
            </Button>
          )}
        </>
      )}
      <section aria-labelledby="audit-heading" className="flex flex-col gap-3">
        <h2 id="audit-heading" className="text-view-heading">
          Audit entries
        </h2>
        {audit.data.items.length === 0 ? (
          <p className="text-body text-ink2">No audit entry was written for this case.</p>
        ) : (
          <AuditEntries caption="Audit entries of this case" entries={audit.data.items} />
        )}
      </section>
    </>
  );
}

/** The log, the replay and the audit entries of one case, open or closed. */
export function CaseLog({ caseId }: Readonly<{ caseId: string }>) {
  const found = useQuery(caseQuery(caseId));
  const session = useQuery({ ...sessionQuery(caseId), enabled: found.data !== undefined });
  const error = (found.data ? null : found.error) ?? (session.data ? null : session.error);
  const reference = found.data?.externalRef ?? null;
  usePageReference(reference, reference === null ? null : `Log and replay: ${reference}`);

  return (
    <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <CaseBreadcrumb caseId={caseId} reference={reference} onCasePage={false} />
        {found.data ? (
          <nav aria-label="Case" className="flex gap-4 text-body">
            <Link className={`text-accent underline ${FOCUS_RING}`} href={`/cases/${caseId}`}>
              Investigation
            </Link>
          </nav>
        ) : null}
      </div>
      <h1 className="text-page-title">
        {found.data ? unbroken(`Log and replay: ${found.data.externalRef}`) : 'Log and replay'}
      </h1>
      {found.data ? (
        <p className="text-body text-ink2">
          {unbroken(found.data.subject)} · Status: {found.data.status}
        </p>
      ) : null}
      {error ? (
        <Problem error={error} />
      ) : session.data ? (
        <SessionLog key={session.data.session.id} sessionId={session.data.session.id} />
      ) : (
        <p className="text-body text-ink2">Loading the case…</p>
      )}
    </main>
  );
}
