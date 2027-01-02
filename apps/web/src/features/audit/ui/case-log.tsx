'use client';

import type { ActionRecord } from '@caselens/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, type RefObject } from 'react';

import { CaseBreadcrumb, caseQuery } from '@/entities/case';
import { sessionActionsQuery, sessionQuery } from '@/entities/session';
import { isFinalAnswer, keepsContent } from '@/shared/api-client';
import { CASE_STATUS_WORDS } from '@/shared/constants/case-words';
import { usePageReference } from '@/shared/hooks/use-page-reference';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { PAGE_FRAME } from '@/shared/ui/page-frame';
import { RequestProblem } from '@/shared/ui/request-problem';
import { unbroken } from '@/shared/ui/unbroken';

import { caseAuditQuery, logQuery, messagesQuery } from '../api/audit';
import { buildTimeline } from '../utils/case-timeline';
import { AuditEntries } from './audit-entries';
import { LogSkeleton, SubjectSkeleton } from './log-skeleton';
import { Replay } from './replay';

const NO_RECORDS: readonly ActionRecord[] = [];

interface Read {
  readonly data: unknown;
  readonly error: Error | null;
  readonly isFetching: boolean;
  readonly refetch: (options: {
    readonly cancelRefetch: boolean;
  }) => Promise<{ readonly isError: boolean }>;
}

/** Nothing to show for it: it was never read, or the server no longer shows it to this person. */
const isMissing = ({ data, error }: Read): boolean =>
  error !== null && (data === undefined || !keepsContent(error));

// A second fast click joins the request of the first.
const readAgain = (read: Read) => read.refetch({ cancelRefetch: false });

interface ProblemProps {
  readonly error: unknown;
  /** Says what could not be loaded. */
  readonly missing: string;
  readonly onRetry: () => void;
}

const Problem = ({ error, missing, onRetry }: ProblemProps) => (
  <RequestProblem
    error={error}
    words={{
      403: {
        title: 'The log of a case is not available for your role.',
        detail: 'Agents read it for the cases they can see, and managers for every case.',
      },
      404: { title: 'This case does not exist, or you cannot see it.' },
    }}
    {...(isFinalAnswer(error) ? {} : { retry: { missing, onRetry } })}
  />
);

interface SessionLogProps {
  /** Null while the case is read: this component then shows that it loads, without a break later. */
  readonly sessionId: string | null;
  readonly found: Read;
  readonly place: RefObject<HTMLElement | null>;
  readonly onRetry: (reads: readonly Read[]) => void;
}

function SessionLog({ sessionId, found, place, onRetry }: SessionLogProps) {
  const id = sessionId ?? '';
  const enabled = sessionId !== null;
  const log = useInfiniteQuery({ ...logQuery(id), enabled });
  const audit = useQuery({ ...caseAuditQuery(id), enabled });
  const recorded = useQuery({ ...sessionActionsQuery(id), enabled });
  const messages = useQuery({ ...messagesQuery(id), enabled });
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

  // The log that is there stays, whatever the answer for its next part was.
  const reads: readonly Read[] = log.isFetchNextPageError ? [audit] : [log, audit];
  const [failed, ...others] = reads.filter(isMissing);
  if (failed) {
    return (
      <Problem
        error={failed.error}
        missing="The log could not be loaded."
        onRetry={() => {
          onRetry([failed, ...others]);
        }}
      />
    );
  }
  // A failed read of the summaries takes nothing away, and neither does the next try.
  const unread = !recorded.data && recorded.errorUpdateCount > 0;
  if (
    sessionId === null ||
    !log.data ||
    !audit.data ||
    (!recorded.data && !unread) ||
    messages.isPending
  ) {
    return (
      <>
        <p role="status" className="sr-only">
          {sessionId === null ? 'Loading the case…' : 'Loading the log…'}
        </p>
        <LogSkeleton />
      </>
    );
  }
  const stale = [found, ...reads, ...(recorded.data ? [recorded] : [])].filter(
    ({ error }) => error !== null,
  );

  const loadMore = async () => {
    const result = await log.fetchNextPage();
    if (!result.isError && !result.hasNextPage) more.current?.focus();
  };

  return (
    <>
      {stale.length === 0 ? null : (
        <RequestProblem
          error={stale[0]?.error}
          retry={{
            missing: 'The log could not be refreshed, so this page may be out of date.',
            onRetry: () => {
              stale.forEach((read) => void readAgain(read));
            },
            kept: true,
            retrying: stale.some(({ isFetching }) => isFetching),
            focusAfter: place,
          }}
        />
      )}
      {unread ? (
        <RequestProblem
          error={recorded.error}
          retry={{
            missing:
              'The summaries of the requested actions could not be loaded, so they are named by their kind only.',
            onRetry: isFinalAnswer(recorded.error) ? undefined : () => void readAgain(recorded),
            kept: true,
            retrying: recorded.isFetching,
            focusAfter: place,
          }}
        />
      ) : null}
      {audit.data.complete ? null : (
        <Message
          tone="progress"
          title="This case has more audit entries than are shown here, so the oldest steps may not name who acted."
          live={{ role: 'status' }}
        />
      )}
      {steps.length === 0 ? (
        <EmptyState icon={Inbox} detail="What the server does in this case appears here.">
          Nothing has happened in this case yet.
        </EmptyState>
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
            // "Load more of the log" below is the next try.
            <RequestProblem
              error={log.error}
              retry={{
                missing: 'The next part of the log could not be loaded.',
                retrying: log.isFetchingNextPage,
              }}
            />
          ) : null}
          {complete ? null : (
            <Button
              variant="outline"
              className="self-start"
              pending={log.isFetchingNextPage}
              pendingWords="Loading more…"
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
          <EmptyState icon={Inbox} detail="Who did what in this case, and when, appears here.">
            No audit entry was written for this case.
          </EmptyState>
        ) : (
          <AuditEntries caption="Audit entries of this case" entries={audit.data.items} />
        )}
      </section>
    </>
  );
}

/** What stands in the place of the log while the page waits for its address. */
export const CaseLogLoading = () => (
  <main id="content" tabIndex={-1} className={`${PAGE_FRAME} max-w-6xl`}>
    <span className="h-[1lh] text-body" />
    <h1 className="text-page-title">Log and replay</h1>
    <SubjectSkeleton />
    <p role="status" className="sr-only">
      Loading the case…
    </p>
    <LogSkeleton />
  </main>
);

/** The log, the replay and the audit entries of one case, open or closed. */
export function CaseLog({ caseId }: Readonly<{ caseId: string }>) {
  const found = useQuery(caseQuery(caseId));
  const session = useQuery({ ...sessionQuery(caseId), enabled: found.data !== undefined });
  const failed = [found, session].find(isMissing);
  const reference = found.data?.externalRef ?? null;
  usePageReference(reference, reference === null ? null : `Log and replay: ${reference}`);
  const title = useRef<HTMLHeadingElement>(null);
  const place = useRef<HTMLDivElement>(null);

  // "Try again" leaves the page with the failed read: `place` holds the focus until there is a result.
  const tryAgain = async (reads: readonly Read[]) => {
    place.current?.focus();
    const answers = await Promise.all(reads.map(readAgain));
    if (answers.some(({ isError }) => isError)) return;
    if (document.activeElement === place.current) title.current?.focus();
  };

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
      <h1
        ref={title}
        tabIndex={-1}
        // On the smallest screens the reference that comes needs a second line.
        className={`text-page-title max-[359px]:min-h-[2lh] ${FOCUS_RING_ANY}`}
      >
        {found.data ? unbroken(`Log and replay: ${found.data.externalRef}`) : 'Log and replay'}
      </h1>
      {found.data ? (
        <p className="text-body text-ink2">
          {unbroken(found.data.subject)} · Status: {CASE_STATUS_WORDS[found.data.status]}
        </p>
      ) : failed ? null : (
        <SubjectSkeleton />
      )}
      <div ref={place} tabIndex={-1} className={`flex flex-col gap-6 ${FOCUS_RING}`}>
        {failed ? (
          <Problem
            error={failed.error}
            missing="The case could not be loaded."
            onRetry={() => void tryAgain([failed])}
          />
        ) : (
          <SessionLog
            sessionId={session.data?.session.id ?? null}
            found={found}
            place={place}
            onRetry={(reads) => void tryAgain(reads)}
          />
        )}
      </div>
    </main>
  );
}
