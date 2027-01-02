import { cn } from '@/shared/ui/cn';
import {
  Skeleton,
  SkeletonButton,
  SkeletonHeading,
  SkeletonLine,
  SkeletonPanel,
} from '@/shared/ui/skeleton';

import { DECISION_PANEL_PLACE, REQUEST_COLUMNS, REQUEST_FRAME } from '../constants/request-layout';
import { AuthoredPart } from './authored-part';
import { SkeletonDetail } from './skeleton-detail';

const FACT_WIDTHS = ['w-24', 'w-36', 'w-36'];

interface RequestSkeletonProps {
  isWaiting: boolean;
}

export function RequestSkeleton({ isWaiting }: Readonly<RequestSkeletonProps>) {
  return (
    <Skeleton className={REQUEST_FRAME}>
      <div className={REQUEST_COLUMNS}>
        <div className="min-w-0">
          <AuthoredPart author="record" detail={<SkeletonDetail />}>
            <SkeletonHeading className="w-64 text-amount" />
            <SkeletonLine className="mt-2 w-96 text-lead" />
          </AuthoredPart>
          <AuthoredPart author="policy" detail={<SkeletonDetail />}>
            <SkeletonLine className="w-44 text-passage-heading" />
            <SkeletonLine className="w-full max-w-2xl" />
            <SkeletonLine className="w-2/3 max-w-md" />
          </AuthoredPart>
          <AuthoredPart author="person" detail={<SkeletonDetail />}>
            <div className="flex flex-col gap-x-8.5 gap-y-3 @min-[600px]/request:flex-row @min-[600px]/request:flex-wrap">
              {FACT_WIDTHS.map((width, index) => (
                <div key={index}>
                  <SkeletonLine className="w-20 text-label" />
                  <SkeletonLine className={cn(width, 'text-passage-heading')} />
                </div>
              ))}
            </div>
          </AuthoredPart>
        </div>
        {isWaiting ? (
          <SkeletonPanel className={DECISION_PANEL_PLACE}>
            <SkeletonLine className="w-32 text-queue-subject" />
            <div>
              <SkeletonLine />
              <SkeletonLine className="w-3/4" />
            </div>
            <SkeletonButton className="w-full" />
            <SkeletonButton className="w-full" />
            <div>
              <SkeletonLine />
              <SkeletonLine />
              <SkeletonLine className="w-1/2" />
            </div>
          </SkeletonPanel>
        ) : null}
      </div>
    </Skeleton>
  );
}
