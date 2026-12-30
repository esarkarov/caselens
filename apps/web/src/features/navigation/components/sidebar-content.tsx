'use client';

import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { meQuery } from '@/entities/person';
import { Logo } from '@/shared/ui/logo';

import { AppNavigation } from './app-navigation';

/**
 * Brand, organization, the role's links, then the controls at the foot. Before `/me` answers it
 * keeps its size and lists nothing.
 */
export function SidebarContent({ foot }: Readonly<{ foot: ReactNode }>) {
  const me = useQuery(meQuery()).data;
  return (
    <div className="flex min-h-full flex-col gap-0.5 px-3 pt-4.5 pb-3 rail:px-2">
      <p className="flex items-center gap-2.5 px-1.5 pb-1 text-queue-subject font-bold text-navink rail:justify-center rail:px-0">
        <Logo margin="fill-navmut" />
        <span className="rail:sr-only">CaseLens</span>
      </p>
      <p className="min-h-5 px-1.5 pb-5 text-label text-navmut rail:sr-only">
        {me?.organization.name}
      </p>
      {me ? <AppNavigation role={me.principal.role} userId={me.principal.userId} /> : null}
      <div className="flex-1" />
      <div className="flex flex-col gap-0.5 border-t border-nav2 pt-2">{foot}</div>
    </div>
  );
}
