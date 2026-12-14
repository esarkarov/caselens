'use client';

import type { AuditEntry } from '@caselens/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState } from 'react';

import { useMe } from '@/features/navigation';
import { ApiError } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { RequestProblem } from '@/shared/ui/request-problem';

import { organizationAuditQuery, type AuditFilter } from '../queries';
import { AuditFilters, type FormFilter } from './audit-filters';
import { AuditTable, actorName } from './audit-table';

const LINK_BUTTON =
  'text-left underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800';

/** A filter set from a row, with the words that say what it narrows the list to. */
interface Narrowed {
  readonly filter: Pick<AuditFilter, 'actor' | 'sessionId'>;
  readonly words: string;
}

const countText = (count: number, more: boolean): string => {
  if (count === 0) return 'No audit entry matches.';
  const shown = count === 1 ? '1 entry is shown' : `${String(count)} entries are shown`;
  return `${shown}, newest first.${more ? ' Older ones follow.' : ' There are no older ones.'}`;
};

export function OrganizationAudit() {
  const [form, setForm] = useState<FormFilter>({});
  const [narrowed, setNarrowed] = useState<Narrowed | null>(null);
  const me = useMe();
  const audit = useInfiniteQuery(organizationAuditQuery({ ...form, ...narrowed?.filter }));
  const status = useRef<HTMLParagraphElement>(null);

  if (audit.error instanceof ApiError && audit.error.status === 403) {
    return (
      <p role="alert" className="text-sm">
        The audit log is not available for your role. Managers and administrators read it.
      </p>
    );
  }
  if (audit.error instanceof ApiError && audit.error.status === 401) {
    return <RequestProblem error={audit.error} />;
  }

  const metadataOnly = me.data?.principal.role === 'admin';
  const narrow = (next: Narrowed) => {
    setNarrowed(next);
    status.current?.focus();
  };
  const loadMore = async () => {
    const result = await audit.fetchNextPage();
    if (!result.isError && !result.hasNextPage) status.current?.focus();
  };
  const entries = audit.data?.pages.flatMap((page) => page.items) ?? [];

  const actorCell = (entry: AuditEntry) => {
    const { actor } = entry;
    if (actor === null) return actorName(entry);
    return (
      <button
        type="button"
        className={LINK_BUTTON}
        aria-label={`${actor.name}: show only this person`}
        onClick={() => {
          narrow({ filter: { actor: actor.userId }, words: `Only entries of ${actor.name}.` });
        }}
      >
        {actor.name}
      </button>
    );
  };
  const caseCell = ({ caseId, sessionId }: AuditEntry) => {
    if (caseId === null || sessionId === null) return 'None';
    return (
      <span className="flex flex-col items-start gap-1">
        {metadataOnly ? null : (
          <Link className="underline" href={`/cases/${caseId}/log`}>
            Log and replay
          </Link>
        )}
        <button
          type="button"
          className={LINK_BUTTON}
          onClick={() => {
            narrow({ filter: { sessionId }, words: 'Only entries of one case.' });
          }}
        >
          Only this case
        </button>
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {metadataOnly ? (
        <p className="text-sm text-slate-700">
          Administrators see who did what and when, without details or case content.
        </p>
      ) : null}
      <AuditFilters
        onApply={setForm}
        onClear={() => {
          setForm({});
          setNarrowed(null);
        }}
      />
      {narrowed === null ? null : (
        <p className="flex flex-wrap items-center gap-3 text-sm">
          {narrowed.words}
          <button
            type="button"
            className={LINK_BUTTON}
            onClick={() => {
              setNarrowed(null);
              status.current?.focus();
            }}
          >
            Show all again
          </button>
        </p>
      )}
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        aria-label="Audit log"
        className="text-sm text-slate-700 focus:outline-2 focus:outline-offset-2 focus:outline-teal-800"
      >
        {audit.data
          ? countText(entries.length, audit.hasNextPage)
          : audit.error
            ? 'No entries are shown.'
            : 'Loading the audit log…'}
      </p>
      {audit.error && !audit.data ? <RequestProblem error={audit.error} /> : null}
      {entries.length === 0 ? null : (
        <AuditTable
          caption="Audit entries of the organization"
          entries={entries}
          actorCell={actorCell}
          caseCell={caseCell}
        />
      )}
      {audit.error && audit.data ? (
        <p role="alert" className="text-sm">
          {audit.isFetchNextPageError
            ? 'Older entries could not be loaded.'
            : 'The audit log could not be refreshed, so this list may be out of date.'}
        </p>
      ) : null}
      {audit.hasNextPage ? (
        <Button
          variant="secondary"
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
