'use client';

import { useQuery } from '@tanstack/react-query';
import { OctagonAlert, RotateCw } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import { isUnauthenticated } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { Logo } from '@/shared/ui/logo';
import { Message } from '@/shared/ui/message';
import { Skeleton, SkeletonLine } from '@/shared/ui/skeleton';

import { useShellPlace } from '../hooks/use-shell-place';
import { AppNavigation } from './app-navigation';
import { RailTooltip } from './rail-tooltip';
import { NavigationSkeleton } from './sidebar-skeleton';

const MENU_PROBLEM = 'The menu could not be loaded.';

/**
 * The page beside it may say the same of `/me`, so this is seen and not announced. The rail has no
 * room for a sentence: it shows two icons, and the sentence in the tooltip of its button.
 */
function MenuProblem({ onRetry }: Readonly<{ onRetry: () => void }>) {
  const { rail } = useShellPlace();
  if (!rail) {
    return (
      <Message
        tone="problem"
        title={MENU_PROBLEM}
        action={
          <Button variant="outline" size="small" onClick={onRetry}>
            Try again
          </Button>
        }
      />
    );
  }
  return (
    <div className="flex flex-col items-center gap-2 rounded-control border-2 border-bad bg-sheet py-2 text-ink">
      <OctagonAlert aria-hidden="true" className="size-5 fill-bad text-sheet" strokeWidth={1.7}>
        <path d="M12 8v4M12 16h.01" />
      </OctagonAlert>
      <p className="sr-only">{MENU_PROBLEM}</p>
      <RailTooltip label={MENU_PROBLEM}>
        <Button
          variant="outline"
          size="small"
          className="size-8.5 px-0"
          aria-label="Try again"
          onClick={onRetry}
        >
          <RotateCw aria-hidden="true" className="size-4.5" strokeWidth={1.7} />
        </Button>
      </RailTooltip>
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
