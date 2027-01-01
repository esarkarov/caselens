import { Skeleton, SkeletonIcon, SkeletonLine } from '@/shared/ui/skeleton';

const LINKS = ['w-14', 'w-20', 'w-16', 'w-14'];

/** The links before the role is known. It has no name of a page: a role may not have it. */
export const NavigationSkeleton = () => (
  <Skeleton className="flex flex-col gap-0.5 text-body">
    {LINKS.map((width, index) => (
      <div
        key={index}
        className="flex h-9.5 items-center gap-2.75 px-2.25 max-lg:h-11 rail:justify-center rail:px-0"
      >
        <SkeletonIcon className="size-4.5" />
        <SkeletonLine className={`${width} rail:hidden`} />
      </div>
    ))}
  </Skeleton>
);

/** The name and the role at the foot, or the circle of the rail. */
export const AccountSkeleton = () => (
  <Skeleton className="flex min-h-11 items-center px-2.25 py-1.5 rail:justify-center rail:px-0">
    <SkeletonIcon className="hidden size-7 rail:block" />
    <div className="rail:hidden">
      <SkeletonLine className="w-28 text-side-pane" />
      <SkeletonLine className="w-20 text-label" />
    </div>
  </Skeleton>
);
