import {
  Skeleton,
  SkeletonButton,
  SkeletonHeading,
  SkeletonLine,
  SkeletonPanel,
} from '@/shared/ui/skeleton';

import { REPLAY_BANNER, REPLAY_COLUMNS } from './replay';

const STEPS = ['w-3/5', 'w-4/5', 'w-1/2', 'w-2/3', 'w-3/4', 'w-3/5'];

/** The line of the subject and the status, below the title. */
export const SubjectSkeleton = () => (
  <Skeleton className="text-body">
    <SkeletonLine className="w-72" />
    <SkeletonLine className="w-1/2 min-[360px]:hidden" />
  </Skeleton>
);

/** The steps and, where they stand side by side, the replay, in the shape of `replay.tsx`. */
export const LogSkeleton = () => (
  <Skeleton className="flex flex-col gap-5">
    <div className={REPLAY_BANNER}>
      <div className="w-full">
        <SkeletonLine className="w-2/3 max-sm:w-full" />
        <SkeletonLine className="w-1/3 sm:hidden" />
      </div>
    </div>
    <div className="flex gap-x-5.5 border-b border-line text-body font-semibold text-muted lg:hidden">
      {['Steps', 'View'].map((tab) => (
        <span key={tab} className="flex h-11 items-center">
          {tab}
        </span>
      ))}
    </div>
    <div className={REPLAY_COLUMNS}>
      <div className="flex flex-col gap-3">
        <SkeletonHeading className="w-40" />
        <div className="text-body">
          <SkeletonLine />
          <SkeletonLine className="w-1/2" />
        </div>
        <div className="flex flex-col gap-1 border-t border-line pt-3 lg:m-1.5">
          <SkeletonLine className="w-20 text-passage-heading" />
          <div className="border-l-5 border-line pl-2.5 text-body">
            <SkeletonLine className="w-4/5" />
          </div>
          <SkeletonLine className="w-52 text-label" />
          <div className="flex flex-col divide-y divide-line text-body">
            {STEPS.map((width, index) => (
              <div key={index} className="py-1.5">
                <div className="flex flex-col gap-1 border-l-3 border-line py-1 pl-3">
                  <SkeletonLine className="w-56 text-label" />
                  <SkeletonLine className={width} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-4 max-lg:hidden">
        <SkeletonHeading className="w-24" />
        {[0, 1].map((row) => (
          <div key={row} className="flex gap-2">
            <SkeletonButton className="h-8.5 w-32" />
            <SkeletonButton className="h-8.5 w-28" />
          </div>
        ))}
        <SkeletonLine className="w-80 text-body" />
        <SkeletonLine className="w-52 text-passage-heading" />
        <SkeletonPanel>
          <SkeletonLine className="w-40 text-queue-subject" />
          <SkeletonLine />
          <SkeletonLine className="w-4/5" />
          <SkeletonLine className="w-3/5" />
        </SkeletonPanel>
      </div>
    </div>
  </Skeleton>
);
