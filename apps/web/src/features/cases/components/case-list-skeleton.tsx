import { cn } from '@/shared/ui/cn';
import {
  Skeleton,
  SkeletonIcon,
  SkeletonLine,
  SkeletonTable,
  type SkeletonColumn,
} from '@/shared/ui/skeleton';

import { CARD, CARD_LIST, CASE_CELL, CASE_HEAD, CASE_HEAD_ROW } from './case-rows';

const column = (name: string, lines: readonly string[], cell = ''): SkeletonColumn => ({
  name,
  head: CASE_HEAD,
  cell: cn(CASE_CELL, 'align-middle', cell),
  lines,
});

const COLUMNS: readonly SkeletonColumn[] = [
  column('Case', ['w-15 text-side-pane']),
  column(
    'Subject',
    ['w-2/5', 'w-3/5', 'w-1/2'].map((width) => `${width} text-queue-subject`),
    'w-full',
  ),
  // Every type has two words, which stand below each other in a narrow table.
  column('Type', ['w-24', 'w-32', 'w-28'], 'max-lg:h-[calc(2lh+2rem)]'),
  column('Status', ['w-20']),
  column('Assignee', ['w-16']),
];

const CARDS = ['w-1/2', 'w-4/5', 'w-3/5', 'w-1/2', 'w-4/5', 'w-3/5'];

/**
 * The table and the list of `case-rows.tsx` without their words. CSS picks one of them at the width
 * where the list does, because the server does not know it.
 */
export const CaseListSkeleton = () => (
  <Skeleton>
    <div className="max-[759px]:hidden">
      <SkeletonTable columns={COLUMNS} headRow={CASE_HEAD_ROW} />
    </div>
    <ul className={cn(CARD_LIST, 'min-[760px]:hidden')}>
      {CARDS.map((width, index) => (
        <li key={index} className={CARD}>
          <SkeletonLine className="w-15 text-side-pane" />
          <SkeletonLine className={`${width} text-queue-subject`} />
          <span className="flex justify-between gap-x-4">
            <SkeletonLine className="w-28" />
            <span className="flex items-center gap-2">
              <SkeletonIcon />
              <SkeletonLine className="w-12" />
            </span>
          </span>
          <SkeletonLine className="w-16 text-side-pane" />
        </li>
      ))}
    </ul>
  </Skeleton>
);
