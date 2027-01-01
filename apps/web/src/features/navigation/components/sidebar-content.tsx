'use client';

import { useQuery } from '@tanstack/react-query';
import { OctagonAlert } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import { isUnauthenticated } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { Logo } from '@/shared/ui/logo';
import { Message } from '@/shared/ui/message';
import { Skeleton, SkeletonLine } from '@/shared/ui/skeleton';

import { useShellPlace } from '../hooks/use-shell-place';
import { AppNavigation } from './app-navigation';
import { NavigationSkeleton } from './sidebar-skeleton';

const MENU_PROBLEM = 'The menu could not be loaded.';

/**
 * The page beside it may say the same of `/me`, so this is seen and not announced. The rail is
 * narrower than a message with its margins, so it has the same sign, words and button below each
 * other.
 */
function MenuProblem({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { rail } = useShellPlace();
  const again = (className?: string) => (
    <Button variant="outline" size="small" className={className} onClick={onRetry}>
      Try again
    </Button>
  );
  if (!rail) return <Message tone="problem" title={MENU_PROBLEM} action={again()} />;
  return (
    <div className="-mx-1 flex flex-col items-center gap-2 rounded-control border-2 border-bad bg-sheet px-0.5 py-2 text-center text-detail text-ink">
      <OctagonAlert aria-hidden="true" className="size-5 fill-bad text-sheet" strokeWidth={1.7}>
        <path d="M12 8v4M12 16h.01" />
      </OctagonAlert>
      <p className="font-bold">{MENU_PROBLEM}</p>
      {again('w-full px-0 text-detail whitespace-normal')}
    </div>
  );
}

/**
 * Brand, organization, the role's links, then the controls at the foot. Before `/me` answers it
 * keeps its size and shows only the shape of the links.
 */
export function SidebarContent({ foot }: Readonly<{ foot: ReactNode }>) {
  const { data: me, error, isPending, refetch } = useQuery(meQuery());
  const place = useRef<HTMLDivElement>(null);
  return (
    <div className="flex min-h-full flex-col gap-0.5 px-3 pt-4.5 pb-3 rail:px-2">
      <p className="flex items-center gap-2.5 px-1.5 pb-1 text-queue-subject font-bold text-navink rail:justify-center rail:px-0">
        <Logo margin="fill-navmut" />
        <span className="rail:sr-only">CaseLens</span>
      </p>
      <div className="min-h-5 px-1.5 pb-5 text-label text-navmut rail:sr-only">
        {isPending ? (
          <Skeleton>
            <SkeletonLine className="w-28" />
          </Skeleton>
        ) : (
          <p>{me?.organization.name}</p>
        )}
      </div>
      <div ref={place} tabIndex={-1} className="outline-none">
        {me ? (
          <AppNavigation role={me.principal.role} userId={me.principal.userId} />
        ) : isPending ? (
          <NavigationSkeleton />
        ) : isUnauthenticated(error) ? null : (
          <MenuProblem
            onRetry={() => {
              place.current?.focus();
              // A second fast click joins the request of the first.
              void refetch({ cancelRefetch: false });
            }}
          />
        )}
      </div>
      <div className="flex-1" />
      <div className="flex flex-col gap-0.5 border-t border-nav2 pt-2">{foot}</div>
    </div>
  );
}
