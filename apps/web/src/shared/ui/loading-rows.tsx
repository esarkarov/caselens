import { Skeleton, SkeletonLine } from '@/shared/ui/skeleton';

const ROWS = ['a', 'b', 'c', 'd', 'e', 'f'];

/**
 * General rows for a page that has no skeleton of its own yet. The sentence that says that it loads
 * stands before them, for everyone: a screen reader does not hear the bars.
 */
export const LoadingRows = () => (
  <Skeleton className="flex flex-col">
    <div className="border-b-2 border-ink min-[760px]:h-9" />
    {ROWS.map((row) => (
      <div
        key={row}
        className="flex h-[7.25rem] flex-col justify-center gap-1 border-b border-line min-[760px]:h-15 min-[760px]:flex-row min-[760px]:items-center min-[760px]:justify-start min-[760px]:gap-6 min-[760px]:px-3"
      >
        <SkeletonLine className="w-16" />
        <SkeletonLine className="w-3/4 min-[760px]:w-1/2" />
        <SkeletonLine className="w-1/2 min-[760px]:w-1/5" />
      </div>
    ))}
  </Skeleton>
);
