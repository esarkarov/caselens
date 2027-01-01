import { cn } from '@/shared/ui/cn';
import { FIELD_LABEL } from '@/shared/ui/field';
import {
  Skeleton,
  SkeletonButton,
  SkeletonField,
  SkeletonLine,
  SkeletonTable,
  type SkeletonColumn,
} from '@/shared/ui/skeleton';
import { TABLE_CELL } from '@/shared/ui/table';

import { ENTRY_ITEM, ENTRY_LIST } from './audit-entries';

const Pair = ({ first, second }: Readonly<{ first: string; second: string }>) => (
  <div className="flex flex-col">
    <SkeletonLine className={first} />
    {/* As high as the button that stands here. */}
    <SkeletonLine className={cn('h-6 text-label', second)} />
  </div>
);

const column = (name: string, lines: readonly string[]): SkeletonColumn => ({
  name,
  head: TABLE_CELL,
  cell: TABLE_CELL,
  lines,
});

const COLUMNS: readonly SkeletonColumn[] = [
  column('Time (UTC)', ['w-44']),
  { ...column('Who', []), draw: <Pair first="w-24" second="w-26" /> },
  column('What', ['w-32', 'w-36', 'w-28']),
  { ...column('Case', []), draw: <Pair first="w-26" second="w-22" /> },
  { ...column('Details', []), draw: <Pair first="w-44" second="w-28" /> },
];

const ITEMS = ['w-32', 'w-36', 'w-28', 'w-34'];

/** The table and the list of `audit-entries.tsx`; CSS picks one at the width the list does. */
export const AuditSkeleton = () => (
  <Skeleton>
    <div className="overflow-hidden max-[759px]:hidden">
      <SkeletonTable columns={COLUMNS} />
    </div>
    <ul className={cn(ENTRY_LIST, 'min-[760px]:hidden')}>
      {ITEMS.map((what) => (
        <li key={what} className={ENTRY_ITEM}>
          <SkeletonLine className="w-44 text-label" />
          <Pair first="w-24" second="w-26" />
          <SkeletonLine className={what} />
          <Pair first="w-26" second="w-22" />
          <Pair first="w-48" second="w-28" />
        </li>
      ))}
    </ul>
  </Skeleton>
);

/** The filters while the page waits for its address. */
export const AuditFiltersSkeleton = () => (
  <Skeleton className="flex flex-wrap items-end gap-x-4 gap-y-3 text-body">
    {['What', 'From (UTC)', 'Before (UTC)'].map((label) => (
      <div key={label} className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{label}</span>
        <SkeletonField className="h-10.75 w-52" />
      </div>
    ))}
    <div className="flex gap-2">
      <SkeletonButton />
      <SkeletonButton className="w-32" />
    </div>
  </Skeleton>
);
