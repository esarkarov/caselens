'use client';

import type { AuditEntry } from '@caselens/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef } from 'react';

import { meQuery } from '@/entities/person';
import { ApiError, isFinalAnswer } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { LoadingRows } from '@/shared/ui/loading-rows';
import { RequestProblem } from '@/shared/ui/request-problem';
import { formatUtcDateTime } from '@/shared/utils/utc-time';

import { organizationAuditQuery } from '../api/audit';
import type { AuditFilter } from '../models/audit-filter';
import type { FormFilter } from '../schemas/filter-fields';
import { actorName } from '../utils/actor-words';
import { auditAddress, filterOf } from '../utils/audit-address';
import { typeWords } from '../utils/audit-words';
import { AuditEntries } from './audit-entries';
import { AuditFilters } from './audit-filters';

const LINK_BUTTON = `inline-flex min-h-6 items-center text-left text-accent underline underline-offset-4 ${FOCUS_RING}`;

const RECORDS = [
  ['Audit log', 'who did what, and when. This page.'],
  ['Case log', 'what the server did in one case.'],
  ['Replay', 'what the case view showed at each step of that log.'],
] as const;

const countText = (count: number, more: boolean): string => {
  const shown = count === 1 ? '1 entry is shown' : `${String(count)} entries are shown`;
  return `${shown}, newest first.${more ? ' Older ones follow.' : ' There are no older ones.'}`;
};

/** The active filters in words. An id in the address is named only once an entry names it. */
function filterWords(filter: AuditFilter, entries: readonly AuditEntry[]): readonly string[] {
  const person = entries.find(({ actor }) => actor?.userId === filter.actor)?.actor?.name;
  return [
    ...(filter.type === undefined ? [] : [`What: ${typeWords(filter.type)}.`]),
    ...(filter.from === undefined ? [] : [`From ${formatUtcDateTime(filter.from)}.`]),
    ...(filter.to === undefined ? [] : [`Before ${formatUtcDateTime(filter.to)}.`]),
    ...(filter.actor === undefined ? [] : [`Only entries of ${person ?? 'one person'}.`]),
    ...(filter.sessionId === undefined ? [] : ['Only entries of one case.']),
  ];
}

/** The part the form holds, without the person or the case chosen from a row. */
const formFilterOf = ({ type, from, to }: AuditFilter): FormFilter => ({
  ...(type === undefined ? {} : { type }),
  ...(from === undefined ? {} : { from }),
  ...(to === undefined ? {} : { to }),
});

export function OrganizationAudit() {
  const filter = filterOf(useSearchParams());
  const me = useQuery(meQuery());
  const audit = useInfiniteQuery(organizationAuditQuery(filter));
  const status = useRef<HTMLParagraphElement>(null);

  if (audit.error instanceof ApiError && audit.error.status === 403) {
    return (
      <p role="alert" className="text-body">
        The audit log is not available for your role. Managers and administrators read it.
      </p>
    );
  }
  if (audit.error instanceof ApiError && audit.error.status === 401) {
    return <RequestProblem error={audit.error} />;
  }

  const metadataOnly = me.data?.principal.role === 'admin';
  const form = formFilterOf(filter);
  // The browser's own history: Next.js follows it, and nothing is asked of its server.
  const show = (next: AuditFilter) => {
    const address = auditAddress(next);
    if (address !== auditAddress(filter)) window.history.pushState(null, '', address);
  };
  const showAndTell = (next: AuditFilter) => {
    show(next);
    status.current?.focus();
  };
  const loadMore = async () => {
    const result = await audit.fetchNextPage();
    if (!result.isError && !result.hasNextPage) status.current?.focus();
  };
  const entries = audit.data?.pages.flatMap((page) => page.items) ?? [];
  const active = filterWords(filter, entries);
  const narrowed = filter.actor !== undefined || filter.sessionId !== undefined;

  const actorCell = (entry: AuditEntry) => {
    const { actor } = entry;
    if (actor === null) return actorName(entry);
    return (
      <span className="flex flex-col items-start">
        <span>{actor.name}</span>
        <button
          type="button"
          className={`${LINK_BUTTON} text-label`}
          aria-label={`Only this person: ${actor.name}`}
          onClick={() => {
            showAndTell({ ...form, actor: actor.userId });
          }}
        >
          Only this person
        </button>
      </span>
    );
  };
  const caseCell = ({ caseId, sessionId }: AuditEntry) => {
    if (caseId === null || sessionId === null) return 'No case';
    return (
      <span className="flex flex-col items-start gap-1 whitespace-nowrap">
        {metadataOnly ? null : (
          <Link className={LINK_BUTTON} href={`/cases/${caseId}/log`}>
            Log and replay
          </Link>
        )}
        <button
          type="button"
          className={`${LINK_BUTTON} text-label`}
          onClick={() => {
            showAndTell({ ...form, sessionId });
          }}
        >
          Only this case
        </button>
      </span>
    );
  };

  const statusText = () => {
    if (!audit.data) return audit.error ? 'No entries are shown.' : 'Loading the audit log…';
    if (entries.length > 0) return countText(entries.length, audit.hasNextPage);
    return active.length === 0 ? 'Nothing is recorded yet.' : 'No entry matches these filters.';
  };

  return (
    <div className="flex flex-col gap-5">
      <ul aria-label="The three records" className="flex flex-col gap-1 text-body text-ink2">
        {RECORDS.map(([name, words]) => (
          <li key={name}>
            <strong className="font-semibold text-ink">{name}:</strong> {words}
          </li>
        ))}
      </ul>
      {metadataOnly ? (
        <p className="text-body text-ink2">
          Administrators see who did what and when, without details or case content.
        </p>
      ) : null}
      <AuditFilters
        key={auditAddress(form)}
        initial={form}
        onApply={(next) => {
          showAndTell({
            ...next,
            ...(filter.actor === undefined ? {} : { actor: filter.actor }),
            ...(filter.sessionId === undefined ? {} : { sessionId: filter.sessionId }),
          });
        }}
        onClear={() => {
          showAndTell({});
        }}
      />
      {active.length === 0 ? null : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body">
          <ul aria-label="Active filters" className="flex flex-wrap gap-x-3 gap-y-1 font-semibold">
            {active.map((words) => (
              <li key={words}>{words}</li>
            ))}
          </ul>
          {narrowed ? (
            <button
              type="button"
              className={LINK_BUTTON}
              onClick={() => {
                showAndTell(form);
              }}
            >
              Show all again
            </button>
          ) : null}
        </div>
      )}
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        aria-label="Audit log"
        className={`text-body text-ink2 ${FOCUS_RING_ANY}`}
      >
        {statusText()}
      </p>
      {audit.data || audit.error ? null : <LoadingRows />}
      {audit.data && entries.length === 0 && active.length > 0 ? (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            showAndTell({});
          }}
        >
          Clear filters
        </Button>
      ) : null}
      {audit.error && !audit.data ? (
        <RequestProblem
          error={audit.error}
          {...(isFinalAnswer(audit.error)
            ? {}
            : {
                retry: {
                  missing: 'The audit log could not be loaded.',
                  onRetry: () => {
                    status.current?.focus();
                    void audit.refetch();
                  },
                },
              })}
        />
      ) : null}
      {entries.length === 0 ? null : (
        <AuditEntries
          caption="Audit entries of the organization"
          entries={entries}
          actorCell={actorCell}
          caseCell={caseCell}
        />
      )}
      {audit.error && audit.data ? (
        <p role="alert" className="text-body">
          {audit.isFetchNextPageError
            ? 'Older entries could not be loaded.'
            : 'The audit log could not be refreshed, so this list may be out of date.'}
        </p>
      ) : null}
      {audit.hasNextPage ? (
        <Button
          variant="outline"
          className="self-start"
          aria-disabled={audit.isFetchingNextPage}
          onClick={() => {
            if (!audit.isFetchingNextPage) void loadMore();
          }}
        >
          Load older entries
        </Button>
      ) : null}
    </div>
  );
}
