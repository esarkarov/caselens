import type { Case } from '@caselens/contracts';
import Link from 'next/link';

import { CASE_TYPE_WORDS } from '@/shared/lib/case-words';
import { formatUtcDateTime } from '@/shared/lib/utc-time';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { TABLE } from '@/shared/ui/table';

import { CaseStatusLabel } from './case-status-label';

export interface CaseRowsProps {
  readonly label: string;
  readonly cases: readonly Case[];
  /** The signed-in person, or `undefined` when `/me` could not be read. */
  readonly userId: string | undefined;
}

const COLUMNS = ['Case', 'Subject', 'Type', 'Status', 'Assignee', 'Updated'] as const;
const CELL = 'px-3 py-4 align-baseline';

const isDone = ({ status }: Case) => status === 'resolved' || status === 'closed';

const assigneeWords = ({ assigneeUserId }: Case, userId: string | undefined) =>
  assigneeUserId === null ? 'Unassigned' : assigneeUserId === userId ? 'You' : 'Assigned';

const Reference = ({ of }: Readonly<{ of: Case }>) => (
  <span className="font-mono text-side-pane">{of.externalRef}</span>
);

const Updated = ({ of }: Readonly<{ of: Case }>) => (
  <time dateTime={of.updatedAt}>{formatUtcDateTime(of.updatedAt)}</time>
);

/** The name starts with the reference, because two cases can have the same subject. */
const SubjectLink = ({ of }: Readonly<{ of: Case }>) => (
  <Link
    aria-label={`${of.externalRef}: ${of.subject}`}
    href={`/cases/${of.id}`}
    className={cn(
      'text-queue-subject wrap-anywhere underline-offset-4 group-hover:underline hover:text-accent hover:underline',
      isDone(of) && 'font-medium',
      FOCUS_RING,
    )}
  >
    {of.subject}
  </Link>
);

export function CaseTable({ label, cases, userId }: CaseRowsProps) {
  return (
    <table aria-label={label} className={TABLE}>
      <thead>
        <tr className="border-b-2 border-ink text-label text-muted">
          {COLUMNS.map((column) => (
            <th key={column} scope="col" className="px-3 py-2 font-semibold">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cases.map((item) => (
          <tr
            key={item.id}
            className={cn('group border-b border-line hover:bg-pane', isDone(item) && 'text-muted')}
          >
            <td className={cn(CELL, 'whitespace-nowrap')}>
              <Reference of={item} />
            </td>
            <td className={cn(CELL, 'w-full')}>
              <SubjectLink of={item} />
            </td>
            <td className={cn(CELL, 'lg:whitespace-nowrap')}>{CASE_TYPE_WORDS[item.type]}</td>
            <td className={cn(CELL, !isDone(item) && 'font-semibold')}>
              <CaseStatusLabel status={item.status} />
            </td>
            <td className={CELL}>{assigneeWords(item, userId)}</td>
            <td className={cn(CELL, 'min-w-28 lg:whitespace-nowrap')}>
              <Updated of={item} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CaseCards({ label, cases, userId }: CaseRowsProps) {
  return (
    <ul aria-label={label} className="flex flex-col border-t-2 border-ink">
      {cases.map((item) => (
        <li
          key={item.id}
          className={cn(
            'group flex flex-col gap-1 border-b border-line py-3',
            isDone(item) && 'text-muted',
          )}
        >
          <Reference of={item} />
          <SubjectLink of={item} />
          <div className="flex flex-wrap justify-between gap-x-4">
            <span>{CASE_TYPE_WORDS[item.type]}</span>
            <span className={isDone(item) ? undefined : 'font-semibold'}>
              <CaseStatusLabel status={item.status} />
            </span>
          </div>
          <div className="flex flex-wrap justify-between gap-x-4 text-side-pane">
            <span>{assigneeWords(item, userId)}</span>
            <span>
              Updated <Updated of={item} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
