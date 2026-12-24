import type { AuditEntry } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';

import { detailFacts, typeWords } from '../audit-words';
import { Timestamp } from './timestamp';

export interface AuditTableProps {
  readonly caption: string;
  readonly entries: readonly AuditEntry[];
  /** Adds a column that says which case an entry belongs to. */
  readonly caseCell?: (entry: AuditEntry) => ReactNode;
  readonly actorCell?: (entry: AuditEntry) => ReactNode;
}

export const actorName = ({ actor }: AuditEntry): string => actor?.name ?? 'System';

/** Audit entries as the server recorded them: codes put into words, names and ids. */
export function AuditTable({ caption, entries, caseCell, actorCell = actorName }: AuditTableProps) {
  return (
    <ScrollRegion label={caption}>
      <table className={TABLE}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            <th scope="col" className={TABLE_CELL}>
              Time
            </th>
            <th scope="col" className={TABLE_CELL}>
              Who
            </th>
            <th scope="col" className={TABLE_CELL}>
              What
            </th>
            {caseCell ? (
              <th scope="col" className={TABLE_CELL}>
                Case
              </th>
            ) : null}
            <th scope="col" className={TABLE_CELL}>
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className={TABLE_ROW} data-type={entry.type}>
              <td className={`${TABLE_CELL} whitespace-nowrap`}>
                <Timestamp at={entry.createdAt} />
              </td>
              <td className={TABLE_CELL}>{actorCell(entry)}</td>
              <th scope="row" className={`${TABLE_CELL} font-medium`}>
                {typeWords(entry.type)}
              </th>
              {caseCell ? <td className={TABLE_CELL}>{caseCell(entry)}</td> : null}
              <td className={TABLE_CELL}>
                <dl className="flex flex-col gap-1">
                  {detailFacts(entry).map(({ label, value }) => (
                    <div key={label}>
                      <dt className="inline text-ink2">{label}: </dt>
                      <dd className="inline">{value}</dd>
                    </div>
                  ))}
                  <div>
                    <dt className="inline text-ink2">Subject: </dt>
                    <dd className="inline font-mono text-label break-all">
                      {entry.subjectType} {entry.subjectId}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-ink2">Request: </dt>
                    <dd className="inline font-mono text-label break-all">{entry.requestId}</dd>
                  </div>
                </dl>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
