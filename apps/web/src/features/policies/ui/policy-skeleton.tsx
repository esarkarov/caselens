import { ROLES } from '@caselens/contracts';

import {
  Skeleton,
  SkeletonHeading,
  SkeletonLine,
  SkeletonTable,
  type SkeletonColumn,
} from '@/shared/ui/skeleton';
import { TABLE_CELL } from '@/shared/ui/table';

const LIMITS: readonly SkeletonColumn[] = [
  { name: 'Role', head: 'py-2 pr-4', cell: TABLE_CELL, lines: ['w-22', 'w-24', 'w-18'] },
  {
    name: 'May approve up to',
    head: 'py-2 text-right',
    cell: 'py-2',
    lines: ['ml-auto w-11', 'ml-auto w-13', 'ml-auto w-15'],
  },
];

const CLAUSES = ['w-32', 'w-40', 'w-36'];

const ClauseShapes = () => (
  <div className="flex flex-col gap-2">
    <SkeletonLine className="w-10 text-label" />
    <div className="flex flex-col gap-7">
      {CLAUSES.map((title) => (
        <div
          key={title}
          className="flex flex-col gap-1 border-l-5 border-double border-line pl-3.5"
        >
          <SkeletonLine className="w-10 text-side-pane" />
          <SkeletonLine className={`${title} text-passage-heading`} />
          <div className="max-w-prose">
            <SkeletonLine />
            <SkeletonLine className="max-sm:w-full sm:w-3/5" />
            <SkeletonLine className="w-1/2 sm:hidden" />
          </div>
          <SkeletonLine className="w-44 text-label" />
        </div>
      ))}
    </div>
  </div>
);

/** The clauses of one version, below their heading. */
export const ClausesSkeleton = () => (
  <Skeleton>
    <ClauseShapes />
  </Skeleton>
);

/** The version in force in the shape of `policy-version.tsx`: its name, limits and clauses. */
export const PolicySkeleton = () => (
  <Skeleton className="flex flex-col gap-5">
    <div className="flex flex-col gap-1">
      <SkeletonHeading className="w-48" />
      <SkeletonLine className="w-52 text-label" />
    </div>
    <div className="flex flex-col gap-8">
      <div className="flex max-w-md flex-col gap-2">
        <SkeletonLine className="w-28 text-passage-heading" />
        <div className="border-t border-line">
          <SkeletonTable columns={LIMITS} rows={ROLES.length} />
        </div>
        <div className="text-label">
          <SkeletonLine />
          <SkeletonLine className="w-1/5" />
        </div>
      </div>
      <div className="flex flex-col gap-3">
        <SkeletonLine className="w-18 text-passage-heading" />
        <ClauseShapes />
      </div>
    </div>
  </Skeleton>
);
