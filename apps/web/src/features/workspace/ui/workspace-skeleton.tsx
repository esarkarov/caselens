import {
  Skeleton,
  SkeletonButton,
  SkeletonHeading,
  SkeletonLine,
  SkeletonPanel,
} from '@/shared/ui/skeleton';

import { PartHeading } from './part-heading';

/** The title of the case: a phone needs two lines for most subjects. */
export const TitleSkeleton = () => (
  <Skeleton>
    <SkeletonLine className="w-120" />
    <SkeletonLine className="w-1/2 sm:hidden" />
  </Skeleton>
);

/** One part of the state of the case: its type and status, what the run does, or a link. */
export const StateSkeleton = () => (
  <Skeleton>
    <SkeletonLine className="w-31" />
  </Skeleton>
);

/** The line that says what to decide, while the server is asked what can be decided. */
export const ReadingLineSkeleton = () => (
  <Skeleton className="text-body leading-7">
    <SkeletonLine className="w-4/5" />
    <SkeletonLine className="w-full sm:hidden" />
    <SkeletonLine className="w-1/2 sm:hidden" />
  </Skeleton>
);

const Passage = ({ last }: Readonly<{ last: string }>) => (
  <div className="text-body">
    <SkeletonLine />
    <SkeletonLine className="w-11/12" />
    <SkeletonLine className={last} />
  </div>
);

/** A case view that is on its way: its caption, a heading, passages and what to decide. */
export const ViewSkeleton = () => (
  <Skeleton className="flex flex-col gap-4">
    <SkeletonLine className="w-4/5 text-body" />
    <SkeletonHeading className="w-3/5" />
    <Passage last="w-3/4" />
    <Passage last="w-1/2" />
    <SkeletonPanel>
      <SkeletonLine className="w-1/3 text-label" />
      <SkeletonLine className="w-3/5 text-queue-subject" />
      <SkeletonLine className="w-4/5" />
      <div className="flex flex-wrap gap-2 pt-1">
        <SkeletonButton />
        <SkeletonButton className="w-28" />
      </div>
    </SkeletonPanel>
    <Passage last="w-2/3" />
  </Skeleton>
);

/** What the server says of each proposal, or the one line that there is none. */
export const ServerCheckSkeleton = ({ proposals }: Readonly<{ proposals: number }>) => (
  <Skeleton>
    {proposals === 0 ? (
      <SkeletonLine className="w-3/5" />
    ) : (
      <>
        {Array.from({ length: proposals }, (_, index) => (
          <div key={index} className="flex flex-col gap-0.5 border-b border-line py-2">
            <SkeletonLine className="w-4/5" />
            <SkeletonLine className="w-2/5" />
          </div>
        ))}
        <div className="text-label">
          <SkeletonLine />
          <SkeletonLine />
          <SkeletonLine className="w-1/3" />
        </div>
      </>
    )}
  </Skeleton>
);

export const RequestsSkeleton = () => (
  <Skeleton>
    <SkeletonLine className="w-3/4" />
  </Skeleton>
);

interface FactsProps {
  readonly names: readonly string[];
}

const Facts = ({ names }: FactsProps) => (
  <div className="flex flex-col gap-1">
    {names.map((name) => (
      <span key={name} className="flex justify-between gap-x-3">
        <span className="text-ink2">{name}</span>
        <SkeletonLine className="w-20" />
      </span>
    ))}
  </div>
);

/** The limits of the roles that have one, below their heading. */
export const LimitsSkeleton = ({ names }: FactsProps) => (
  <Skeleton>
    <Facts names={names} />
    <div className="mt-1.5 text-label">
      <SkeletonLine />
      <SkeletonLine className="w-2/3" />
    </div>
  </Skeleton>
);

/** The record pane, whose headings are known before the case is. */
export const RecordSkeleton = () => (
  <>
    <p className="text-label text-ink2">From the server, not the agent.</p>
    <PartHeading>Server check</PartHeading>
    <ServerCheckSkeleton proposals={2} />
    <PartHeading>Requests</PartHeading>
    <RequestsSkeleton />
    <PartHeading>Case</PartHeading>
    <Skeleton>
      <Facts names={['Type', 'Status', 'Customer', 'Order', 'Assignee']} />
    </Skeleton>
    <PartHeading>What the agent read</PartHeading>
    <Skeleton className="flex flex-col gap-1.5">
      <SkeletonLine className="w-4/5" />
      <SkeletonLine className="w-3/5" />
      <SkeletonLine className="w-2/3" />
    </Skeleton>
  </>
);

/** The activity pane: the question, and the latest run with its steps. */
export const ActivitySkeleton = () => (
  <Skeleton>
    <div className="mt-3 flex flex-col items-start gap-2">
      <span className="text-label font-semibold text-ink">Question for the agent</span>
      <span className="h-[5.5rem] w-full rounded-control border-[1.5px] border-line" />
      <SkeletonButton className="w-32" />
    </div>
    <div className="mt-5 border-t border-line pt-3">
      <SkeletonLine className="mb-1.5 w-20 text-label" />
      <div className="flex flex-col gap-3">
        <div className="border-l-4 border-line pl-2.5">
          <SkeletonLine />
          <SkeletonLine className="w-1/2" />
        </div>
        <div className="flex flex-col gap-1">
          <SkeletonLine className="w-3/5" />
          <SkeletonLine className="w-1/2" />
          <SkeletonLine className="w-3/5" />
        </div>
      </div>
    </div>
  </Skeleton>
);
