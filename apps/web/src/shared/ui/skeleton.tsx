import type { ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';
import { TABLE, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';

const BAR = 'block bg-line motion-safe:animate-skeleton';

interface PartProps {
  readonly className?: string;
}

/**
 * The shape of a page that is being read, put together from the parts below. A screen reader does
 * not hear it: the page says "Loading cases…" once, in a live region of its own.
 */
export const Skeleton = ({
  className,
  children,
}: PartProps & Readonly<{ children: ReactNode }>) => (
  <div aria-hidden="true" className={cn('seen-after-a-moment', className)}>
    {children}
  </div>
);

/** One line of text. With the text class of the real words it is exactly as high as they are. */
export const SkeletonLine = ({ className }: PartProps) => (
  <span className={cn('flex h-[1lh] max-w-full items-center', className)}>
    <span className={cn(BAR, 'h-[0.7em] w-full')} />
  </span>
);

export const SkeletonHeading = ({ className }: PartProps) => (
  <SkeletonLine className={cn('w-64 text-view-heading', className)} />
);

/** An icon or an avatar. */
export const SkeletonIcon = ({ className }: PartProps) => (
  <span className={cn(BAR, 'size-4 shrink-0 rounded-full', className)} />
);

export const SkeletonButton = ({ className }: PartProps) => (
  <span className={cn(BAR, 'h-10.5 w-36 rounded-control max-lg:h-11.5', className)} />
);

/** A field keeps its border, so it is not taken for a button. */
export const SkeletonField = ({ className }: PartProps) => (
  <span
    className={cn(
      'flex h-10.5 w-full items-center rounded-control border-[1.5px] border-line px-3 text-body',
      className,
    )}
  >
    <span className={cn(BAR, 'h-[0.7em] w-1/3')} />
  </span>
);

/** The frame of a panel beside or below the content; what is in it comes from the caller. */
export const SkeletonPanel = ({
  className,
  children,
}: PartProps & Readonly<{ children: ReactNode }>) => (
  <div
    data-skeleton="panel"
    className={cn(
      'flex flex-col gap-2.5 border-l-5 border-line bg-pane px-5 pt-4.5 pb-5',
      className,
    )}
  >
    {children}
  </div>
);

export interface SkeletonColumn {
  /** The real name of the column, which is known before the rows are. */
  readonly name: string;
  readonly head?: string;
  readonly cell?: string;
  /** The classes of the line in this column, one after another down the rows. */
  readonly lines: readonly string[];
  /** Drawn instead of a line where the cell holds more than one, such as a field and a button. */
  readonly draw?: ReactNode;
}

export const SkeletonTableRow = ({
  columns,
  index,
}: Readonly<{ columns: readonly SkeletonColumn[]; index: number }>) => (
  <tr className={TABLE_ROW}>
    {columns.map(({ name, cell, lines, draw }) => (
      <td key={name} className={cell}>
        {draw ?? <SkeletonLine className={lines[index % lines.length] ?? ''} />}
      </td>
    ))}
  </tr>
);

export interface SkeletonTableProps {
  readonly columns: readonly SkeletonColumn[];
  readonly rows?: number;
  readonly headRow?: string;
}

export const SkeletonTable = ({
  columns,
  rows = 6,
  headRow = TABLE_HEAD_ROW,
}: SkeletonTableProps) => (
  <table className={TABLE}>
    <thead>
      <tr className={headRow}>
        {columns.map(({ name, head }) => (
          <th key={name} scope="col" className={head}>
            {name}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {Array.from({ length: rows }, (_, index) => (
        <SkeletonTableRow key={index} columns={columns} index={index} />
      ))}
    </tbody>
  </table>
);
