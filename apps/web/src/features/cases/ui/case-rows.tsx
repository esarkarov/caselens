import type { Case } from '@caselens/contracts';
import Link from 'next/link';

import { CASE_TYPE_WORDS } from '@/shared/constants/case-words';
import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { TABLE } from '@/shared/ui/table';
import { unbroken } from '@/shared/ui/unbroken';

import { CaseStatusLabel } from './case-status-label';

export interface CaseRowsProps {
  readonly label: string;
  readonly cases: readonly Case[];
  /** The signed-in person, or `undefined` when `/me` could not be read. */
  readonly userId: string | undefined;
}

const COLUMNS = ['Case', 'Subject', 'Type', 'Status', 'Assignee'] as const;

/** The measures of both looks, shared with `case-list-skeleton.tsx`, so that nothing jumps. */
export const CASE_HEAD_ROW = 'border-b-2 border-ink text-label text-muted';
export const CASE_HEAD = 'px-3 py-2 font-semibold';
export const CASE_CELL = 'px-3 py-4 align-baseline';
export const CARD_LIST = 'flex flex-col border-t-2 border-ink';
export const CARD = 'flex flex-col gap-1 border-b border-line py-3';

const isDone = ({ status }: Case) => status === 'resolved' || status === 'closed';

const assigneeWords = ({ assigneeUserId }: Case, userId: string | undefined) =>
  assigneeUserId === null ? 'Unassigned' : assigneeUserId === userId ? 'You' : 'Assigned';

const Reference = ({ of }: Readonly<{ of: Case }>) => (
  <span className="font-mono text-side-pane">{unbroken(of.externalRef)}</span>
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
    {unbroken(of.subject)}
  </Link>
);

export function CaseTable({ label, cases, userId }: CaseRowsProps) {
  return (
    <table aria-label={label} className={TABLE}>
      <thead>
        <tr className={CASE_HEAD_ROW}>
          {COLUMNS.map((column) => (
            <th key={column} scope="col" className={CASE_HEAD}>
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
            <td className={cn(CASE_CELL, 'whitespace-nowrap')}>
              <Reference of={item} />
            </td>
            <td className={cn(CASE_CELL, 'w-full')}>
              <SubjectLink of={item} />
            </td>
            <td className={cn(CASE_CELL, 'lg:whitespace-nowrap')}>{CASE_TYPE_WORDS[item.type]}</td>
            <td className={cn(CASE_CELL, !isDone(item) && 'font-semibold')}>
              <CaseStatusLabel status={item.status} />
            </td>
            <td className={CASE_CELL}>{assigneeWords(item, userId)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function CaseCards({ label, cases, userId }: CaseRowsProps) {
  return (
    <ul aria-label={label} className={CARD_LIST}>
      {cases.map((item) => (
        <li key={item.id} className={cn('group', CARD, isDone(item) && 'text-muted')}>
          <Reference of={item} />
          <SubjectLink of={item} />
          <div className="flex flex-wrap justify-between gap-x-4">
            <span>{CASE_TYPE_WORDS[item.type]}</span>
            <span className={isDone(item) ? undefined : 'font-semibold'}>
              <CaseStatusLabel status={item.status} />
            </span>
          </div>
          <span className="text-side-pane">{assigneeWords(item, userId)}</span>
        </li>
      ))}
    </ul>
  );
}
