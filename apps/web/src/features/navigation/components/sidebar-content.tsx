'use client';

import type { ReactNode } from 'react';

import { useMe } from '../queries';
import { AppNavigation } from './app-navigation';

/** The product's mark: a margin and lines of a file. No marker colour: it is not a call to look. */
function BrandMark() {
  return (
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="shrink-0">
      <path d="M3 3h5v18H3z" className="fill-navmut" />
      <path
        d="M11 4h10M11 9.3h10M11 14.6h7M11 20h4"
        className="stroke-current"
        strokeWidth="2.4"
        fill="none"
      />
    </svg>
  );
}

/**
 * Brand, organization, the role's links, then the controls at the foot. Before `/me` answers it
 * keeps its size and lists nothing.
 */
export function SidebarContent({ foot }: Readonly<{ foot: ReactNode }>) {
  const me = useMe().data;
  return (
    <div className="flex min-h-full flex-col gap-0.5 px-3 pt-4.5 pb-3 rail:px-2">
      <p className="flex items-center gap-2.5 px-1.5 pb-1 text-queue-subject font-bold text-navink rail:justify-center rail:px-0">
        <BrandMark />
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
