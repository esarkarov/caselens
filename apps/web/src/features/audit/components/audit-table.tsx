import type { AuditEntry } from '@caselens/contracts';
import type { ReactNode } from 'react';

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

const CELL = 'py-2 pr-4 align-top';

/** Audit entries as the server recorded them: codes put into words, names and ids. */
export function AuditTable({ caption, entries, caseCell, actorCell = actorName }: AuditTableProps) {
  return (
    // Scrollable regions need a tab stop, or a keyboard cannot scroll them.
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
    >
      <table className="w-full border-collapse text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-slate-400">
            <th scope="col" className={CELL}>
              Time
            </th>
            <th scope="col" className={CELL}>
              Who
            </th>
            <th scope="col" className={CELL}>
              What
            </th>
            {caseCell ? (
              <th scope="col" className={CELL}>
                Case
              </th>
            ) : null}
            <th scope="col" className={CELL}>
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <tr key={entry.id} className="border-b border-slate-200" data-type={entry.type}>
              <td className={`${CELL} whitespace-nowrap`}>
                <Timestamp at={entry.createdAt} />
              </td>
              <td className={CELL}>{actorCell(entry)}</td>
              <th scope="row" className={`${CELL} font-medium`}>
                {typeWords(entry.type)}
              </th>
              {caseCell ? <td className={CELL}>{caseCell(entry)}</td> : null}
              <td className={CELL}>
                <dl className="flex flex-col gap-1">
                  {detailFacts(entry).map(({ label, value }) => (
                    <div key={label}>
                      <dt className="inline text-slate-700">{label}: </dt>
                      <dd className="inline">{value}</dd>
                    </div>
                  ))}
                  <div>
                    <dt className="inline text-slate-700">Subject: </dt>
                    <dd className="inline font-mono text-xs break-all">
                      {entry.subjectType} {entry.subjectId}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-slate-700">Request: </dt>
                    <dd className="inline font-mono text-xs break-all">{entry.requestId}</dd>
                  </div>
                </dl>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
