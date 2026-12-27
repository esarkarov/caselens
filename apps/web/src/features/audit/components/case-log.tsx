'use client';

import type { ActionRecord, LogEntry } from '@caselens/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';

import { useCase } from '@/features/cases';
import { CaseBreadcrumb, usePageReference } from '@/features/navigation';
import { AUTHOR_LABELS, sessionActionsQuery, sessionQuery } from '@/features/workspace';
import { ApiError } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { PAGE_FRAME } from '@/shared/ui/page-frame';
import { RequestProblem } from '@/shared/ui/request-problem';

import { buildTimeline, type Actor, type TimelineStep } from '../case-timeline';
import { caseAuditQuery, logQuery } from '../queries';
import { AuditTable } from './audit-table';
import { ReplayedView } from './replayed-view';
import { Timestamp } from './timestamp';

const NO_RECORDS: readonly ActionRecord[] = [];

function actorWords(actor: Actor): string {
  switch (actor.kind) {
    case 'user':
      return actor.name === null ? 'A person' : `${actor.name} (person)`;
    case 'agent':
    case 'caselens':
    case 'unknown':
      return AUTHOR_LABELS[actor.kind];
    case 'system':
      return 'System';
  }
}

function quoteCaption(actor: Actor): string {
  switch (actor.kind) {
    case 'caselens':
      return 'Written by CaseLens:';
    case 'agent':
      return 'Written by the agent, not checked by the server:';
    case 'unknown':
    case 'user':
    case 'system':
      return 'The log does not say who wrote this:';
  }
}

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

interface StepListProps {
  readonly steps: readonly TimelineStep[];
  readonly selected: number;
  readonly onSelect: (id: string) => void;
}

function StepList({ steps, selected, onSelect }: StepListProps) {
  return (
    <ol aria-label="Steps" className="flex flex-col divide-y divide-line text-body">
      {steps.map((step, index) => (
        <li key={step.id} className="flex flex-col gap-1 py-2">
          <span className="text-ink2">
            <Timestamp at={step.at} /> · {actorWords(step.actor)}
          </span>
          <button
            type="button"
            aria-current={index === selected ? 'step' : undefined}
            className={`text-left underline-offset-4 hover:underline aria-[current=step]:border-l-4 aria-[current=step]:border-accent aria-[current=step]:pl-2 aria-[current=step]:font-semibold ${FOCUS_RING}`}
            onClick={() => {
              onSelect(step.id);
            }}
          >
            {step.what}
          </button>
          {step.quote === null ? null : (
            <figure>
              <figcaption className="text-ink2">{quoteCaption(step.actor)}</figcaption>
              <blockquote className="border-l-2 border-line pl-3 break-words whitespace-pre-line">
                {step.quote}
              </blockquote>
            </figure>
          )}
        </li>
      ))}
    </ol>
  );
}

interface ReplayProps {
  readonly sessionId: string;
  readonly entries: readonly LogEntry[];
  readonly steps: readonly TimelineStep[];
  readonly actions: Parameters<typeof ReplayedView>[0]['actions'];
  readonly records: readonly ActionRecord[];
}

function Replay({ sessionId, entries, steps, actions, records }: ReplayProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = Math.max(
    0,
    steps.findIndex((step) => step.id === selectedId),
  );
  const step = steps[selected];
  if (!step) return null;
  const decisions = steps.slice(0, selected + 1).filter((past) => past.decision);
  const move = (to: number) => {
    const target = steps[to];
    if (target) setSelectedId(target.id);
  };

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <section aria-labelledby="log-heading" className="flex flex-col gap-3">
        <h2 id="log-heading" className="text-view-heading">
          What happened
        </h2>
        <p className="text-body text-ink2">
          Recorded by the server, in order. Select a step to see the case as it was then.
        </p>
        <StepList steps={steps} selected={selected} onSelect={setSelectedId} />
      </section>
      <section aria-labelledby="replay-heading" className="flex min-w-0 flex-col gap-4">
        <h2 id="replay-heading" className="text-view-heading">
          Replay
        </h2>
        {/* `aria-disabled` keeps the focus on a button that has reached the end. */}
        <div role="group" aria-label="Replay controls" className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            aria-disabled={selected === 0}
            size="small"
            onClick={() => {
              move(selected - 1);
            }}
          >
            Previous step
          </Button>
          <Button
            variant="outline"
            aria-disabled={selected === steps.length - 1}
            size="small"
            onClick={() => {
              move(selected + 1);
            }}
          >
            Next step
          </Button>
        </div>
        <p role="status" aria-label="Current step" className="text-body">
          Step {selected + 1} of {steps.length}: {actorWords(step.actor)}. {step.what}.
        </p>
        <section aria-labelledby="seen-heading" className="flex flex-col gap-3">
          <h3 id="seen-heading" className="text-passage-heading">
            What the case view showed
          </h3>
          <ReplayedView
            sessionId={sessionId}
            entries={entries}
            seq={step.seq}
            actions={actions}
            records={records}
          />
        </section>
        <section aria-labelledby="decided-heading" className="flex flex-col gap-2 text-body">
          <h3 id="decided-heading" className="text-passage-heading">
            What the server had decided by then
          </h3>
          {decisions.length === 0 ? (
            <p className="text-ink2">No action had been requested.</p>
          ) : (
            <ul aria-label="Decisions so far" className="flex flex-col gap-1">
              {decisions.map((decision) => (
                <li key={decision.id}>
                  {actorWords(decision.actor)}: {decision.what}
                </li>
              ))}
            </ul>
          )}
        </section>
      </section>
    </div>
  );
}

function SessionLog({ sessionId }: Readonly<{ sessionId: string }>) {
  const log = useInfiniteQuery(logQuery(sessionId));
  const audit = useQuery(caseAuditQuery(sessionId));
  const recorded = useQuery(sessionActionsQuery(sessionId));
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
  if (!log.data || !audit.data || (!recorded.data && !unread)) {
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
            steps={steps}
            actions={known}
            records={recorded.data?.actions ?? NO_RECORDS}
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
          <AuditTable caption="Audit entries of this case" entries={audit.data.items} />
        )}
      </section>
    </>
  );
}

/** The log, the replay and the audit entries of one case, open or closed. */
export function CaseLog({ caseId }: Readonly<{ caseId: string }>) {
  const found = useCase(caseId);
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
        {found.data ? `Log and replay: ${found.data.externalRef}` : 'Log and replay'}
      </h1>
      {found.data ? (
        <p className="text-body text-ink2">
          {found.data.subject} · Status: {found.data.status}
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
