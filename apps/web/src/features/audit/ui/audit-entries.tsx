'use client';

import type { AuditEntry } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { useMinWidth } from '@/shared/hooks/use-min-width';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';

import { actorName } from '../utils/actor-words';
import { entryDetails, typeWords, type DetailFact } from '../utils/audit-words';
import { Timestamp } from './timestamp';

/** These classes give the list its size; the skeleton uses the same ones. */
export const ENTRY_LIST = 'flex flex-col border-t-2 border-ink text-body';
export const ENTRY_ITEM = 'flex flex-col gap-1 border-b border-line py-3';

export interface AuditEntriesProps {
  readonly caption: string;
  readonly entries: readonly AuditEntry[];
  /** Adds which case an entry belongs to. */
  readonly caseCell?: (entry: AuditEntry) => ReactNode;
  readonly actorCell?: (entry: AuditEntry) => ReactNode;
}

type Rows = Required<Pick<AuditEntriesProps, 'actorCell'>> & Omit<AuditEntriesProps, 'actorCell'>;

const Facts = ({
  facts,
  className,
}: Readonly<{ facts: readonly DetailFact[]; className?: string }>) => (
  <dl className="flex flex-col gap-1">
    {facts.map(({ label, value }) => (
      <div key={label}>
        <dt className="inline text-ink2">{label}: </dt>
        <dd className={`inline wrap-anywhere ${className ?? ''}`}>{value}</dd>
      </div>
    ))}
  </dl>
);

/** The details in words, then the ids, closed until somebody needs them. */
function Details({ entry }: Readonly<{ entry: AuditEntry }>) {
  const { facts, ids } = entryDetails(entry);
  return (
    <div className="flex flex-col items-start gap-1">
      {facts.length === 0 ? null : <Facts facts={facts} />}
      <details>
        <summary
          className={`w-fit cursor-pointer text-label leading-6 text-ink2 underline-offset-4 hover:underline ${FOCUS_RING}`}
        >
          Technical details
        </summary>
        <div className="pt-1 text-label">
          <Facts
            className="font-mono"
            facts={[
              { label: 'Subject', value: `${entry.subjectType} ${entry.subjectId}` },
              { label: 'Request', value: entry.requestId },
              ...ids,
            ]}
          />
        </div>
      </details>
    </div>
  );
}

function EntryTable({ caption, entries, caseCell, actorCell }: Rows) {
  const columns = ['Time (UTC)', 'Who', 'What', ...(caseCell ? ['Case'] : []), 'Details'];
  return (
    <ScrollRegion label={caption}>
      <table className={TABLE}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            {columns.map((column) => (
              <th key={column} scope="col" className={TABLE_CELL}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className={TABLE_ROW} data-type={entry.type}>
              <td className={`${TABLE_CELL} whitespace-nowrap`}>
                <Timestamp at={entry.createdAt} />
              </td>
              <td className={TABLE_CELL}>{actorCell(entry)}</td>
              <th scope="row" className={`${TABLE_CELL} font-semibold`}>
                {typeWords(entry.type)}
              </th>
              {caseCell ? <td className={TABLE_CELL}>{caseCell(entry)}</td> : null}
              <td className={TABLE_CELL}>
                <Details entry={entry} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

const EntryList = ({ caption, entries, caseCell, actorCell }: Rows) => (
  <ul aria-label={caption} className={ENTRY_LIST}>
    {entries.map((entry) => (
      <li key={entry.id} className={ENTRY_ITEM} data-type={entry.type}>
        <span className="text-label whitespace-nowrap text-ink2">
          <Timestamp at={entry.createdAt} />
        </span>
        <div>{actorCell(entry)}</div>
        <p className="font-semibold">{typeWords(entry.type)}</p>
        {caseCell ? <div>{caseCell(entry)}</div> : null}
        <Details entry={entry} />
      </li>
    ))}
  </ul>
);

/** Audit entries as the server recorded them: a table, or a list below 760 px. */
export function AuditEntries({ actorCell = actorName, ...props }: AuditEntriesProps) {
  const Rows = useMinWidth('760px') ? EntryTable : EntryList;
  return <Rows {...props} actorCell={actorCell} />;
}
