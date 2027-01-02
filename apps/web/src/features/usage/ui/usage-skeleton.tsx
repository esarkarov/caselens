import { cn } from '@/shared/ui/cn';
import { FIELD_LABEL } from '@/shared/ui/field';
import {
  Skeleton,
  SkeletonButton,
  SkeletonField,
  SkeletonHeading,
  SkeletonLine,
  SkeletonTable,
  type SkeletonColumn,
} from '@/shared/ui/skeleton';
import { TABLE_CELL } from '@/shared/ui/table';

import { METRIC, METRICS, NUMBER, SUMS, USAGE_ITEM, USAGE_LIST } from './usage-rows';

const COLUMNS: readonly SkeletonColumn[] = [
  { name: 'Day (UTC)', head: TABLE_CELL, cell: TABLE_CELL, lines: ['w-24'] },
  { name: 'Person', head: TABLE_CELL, cell: TABLE_CELL, lines: ['w-32', 'w-28', 'w-36'] },
  ...SUMS.map(({ label }) => ({
    name: label,
    head: NUMBER,
    cell: NUMBER,
    lines: ['ml-auto w-14', 'ml-auto w-10', 'ml-auto w-16'],
  })),
];

const ITEMS = ['w-32', 'w-28', 'w-36'];

/** The days form before the browser's clock is known, which only the server's page shows. */
export const UsageFormSkeleton = () => (
  <Skeleton className="flex flex-wrap items-end gap-4 text-body">
    {['First day (UTC)', 'Last day (UTC, included)'].map((label) => (
      <div key={label} className="flex flex-col gap-1">
        <span className={FIELD_LABEL}>{label}</span>
        <SkeletonField className="h-10.75 w-40" />
      </div>
    ))}
    <SkeletonButton className="w-33" />
  </Skeleton>
);

/** The summary, the chart and the rows of `usage-report.tsx`; CSS picks the table or the list. */
export const UsageSkeleton = () => (
  <Skeleton className="flex flex-col gap-6">
    <div className="flex flex-col gap-3">
      <SkeletonHeading className="w-28" />
      <div className="text-body">
        <SkeletonLine className="w-104" />
        <SkeletonLine className="w-1/3 sm:hidden" />
      </div>
      <div className={METRICS}>
        {SUMS.map(({ label }) => (
          <div key={label} className={METRIC}>
            <span className="text-label text-ink2">{label}</span>
            <SkeletonHeading className="w-20" />
          </div>
        ))}
      </div>
    </div>
    <div className="flex max-w-3xl flex-col gap-3">
      <SkeletonHeading className="w-60" />
      <div className="text-body">
        <SkeletonLine className="sm:w-4/5" />
        <SkeletonLine className="w-4/5 sm:hidden" />
      </div>
      <div className="flex flex-col gap-1 pt-2">
        <div className="flex h-44 items-end justify-around gap-3 border-b border-line">
          {['h-1/2', 'h-4/5', 'h-1/3', 'h-3/5', 'h-2/5'].map((height) => (
            <span
              key={height}
              className={cn('grow bg-line motion-safe:animate-skeleton', height)}
            />
          ))}
        </div>
        <span className="h-5" />
      </div>
    </div>
    <div className="flex flex-col gap-3">
      <SkeletonHeading className="w-48" />
      <div className="max-[759px]:hidden">
        <SkeletonTable columns={COLUMNS} />
      </div>
      <ul className={cn(USAGE_LIST, 'min-[760px]:hidden')}>
        {ITEMS.map((name) => (
          <li key={name} className={USAGE_ITEM}>
            <SkeletonLine className={name} />
            <SkeletonLine className="w-20 text-label" />
            {SUMS.map(({ label }) => (
              <span key={label} className="flex justify-between gap-4">
                <span className="text-ink2">{label}</span>
                <SkeletonLine className="w-12" />
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  </Skeleton>
);
