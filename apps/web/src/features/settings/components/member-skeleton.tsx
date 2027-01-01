import {
  Skeleton,
  SkeletonButton,
  SkeletonField,
  SkeletonLine,
  SkeletonTable,
  type SkeletonColumn,
} from '@/shared/ui/skeleton';
import { TABLE_CELL } from '@/shared/ui/table';

const NAMES = ['w-28', 'w-32', 'w-24', 'w-30'];

const ChangeRole = () => (
  <div className="flex min-h-17 flex-wrap items-center gap-2 lg:min-h-10.75">
    <SkeletonField className="h-9.75 w-36" />
    <SkeletonButton className="h-8.5 w-25 max-lg:h-8.5" />
    <SkeletonLine className="w-40 text-label" />
  </div>
);

const column = (name: string, lines: readonly string[]): SkeletonColumn => ({
  name,
  head: TABLE_CELL,
  cell: TABLE_CELL,
  lines,
});

const COLUMNS: readonly SkeletonColumn[] = [
  column('Name', NAMES),
  column('Email', ['w-44', 'w-48', 'w-40']),
  column('Role', ['w-24', 'w-20']),
  { ...column('Change role', []), draw: <ChangeRole /> },
];

/** The table and the cards of `member-settings.tsx`; CSS picks one at the width the list does. */
export const MemberSkeleton = () => (
  <Skeleton>
    <div className="max-[639px]:hidden">
      <SkeletonTable columns={COLUMNS} rows={NAMES.length} />
    </div>
    <ul className="flex flex-col border-t-2 border-ink text-body min-[640px]:hidden">
      {NAMES.map((name) => (
        <li key={name} className="flex flex-col gap-1 border-b border-line py-3">
          <SkeletonLine className={name} />
          <SkeletonLine className="w-48" />
          <SkeletonLine className="w-24" />
          <div className="pt-1">
            <ChangeRole />
          </div>
        </li>
      ))}
    </ul>
  </Skeleton>
);
