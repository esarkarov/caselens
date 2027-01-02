'use client';

import type { Role } from '@caselens/contracts';
import {
  BookOpen,
  Briefcase,
  ChartColumn,
  ListChecks,
  Settings,
  Stamp,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useWaitingCount } from '@/features/approvals';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { useShellPlace } from '../hooks/use-shell-place';
import { linksFor, type NavigationLink } from '../utils/links';
import { isCurrent } from '../utils/page-name';
import { CountMarker } from './count-marker';
import { RailTooltip } from './rail-tooltip';

const ICONS: Readonly<Record<string, LucideIcon>> = {
  '/cases': Briefcase,
  '/approvals': Stamp,
  '/policies': BookOpen,
  '/audit': ListChecks,
  '/usage': ChartColumn,
  '/settings': Settings,
};

/** A link or button of the sidebar; the current link has a bar at its edge and a heavier weight. */
export const SIDEBAR_ITEM = [
  'relative flex h-9.5 w-full items-center gap-2.75 rounded-control px-2.25 text-left whitespace-nowrap',
  'font-medium text-navmut hover:bg-nav2 hover:text-navink max-lg:h-11',
  'aria-[current=page]:border-l-3 aria-[current=page]:border-navink aria-[current=page]:bg-nav2',
  'aria-[current=page]:pl-1.5 aria-[current=page]:font-bold aria-[current=page]:text-navink',
  'rail:justify-center rail:px-0 rail:aria-[current=page]:pl-0',
  FOCUS_RING,
].join(' ');

interface ItemProps {
  readonly link: NavigationLink;
  readonly current: boolean;
  readonly count: string | null;
}

function Item({ link, current, count }: ItemProps) {
  const { closeDrawer } = useShellPlace();
  const Icon = ICONS[link.href];
  const name = count === null ? link.label : `${link.label}, ${count} waiting`;
  return (
    <li>
      <RailTooltip label={name}>
        <Link
          className={SIDEBAR_ITEM}
          href={link.href}
          aria-current={current ? 'page' : undefined}
          aria-label={count === null ? undefined : name}
          onClick={closeDrawer}
        >
          {Icon ? (
            <Icon aria-hidden="true" className="size-4.5 shrink-0" strokeWidth={1.7} />
          ) : null}
          <span className="rail:sr-only">{link.label}</span>
          {count === null ? null : (
            <>
              {/* Keeps "Approvals 2" two words, so the name contains what is seen. */}{' '}
              <CountMarker count={count} />
            </>
          )}
        </Link>
      </RailTooltip>
    </li>
  );
}

/** Asks for the count only where the role has the Approvals link. */
function ApprovalsItem(props: Readonly<Omit<ItemProps, 'count'> & { userId: string }>) {
  const count = useWaitingCount(props.userId);
  return <Item link={props.link} current={props.current} count={count} />;
}

/**
 * The routes the signed-in role can use, for convenience only: the server decides access. Nothing
 * is listed until `/me` answers, so no other role's links ever show.
 */
export function AppNavigation({ role, userId }: Readonly<{ role: Role; userId: string }>) {
  const pathname = usePathname();
  const links = linksFor(role);
  if (links.length === 0) return null;

  return (
    <nav aria-label="Main">
      <ul className="flex flex-col gap-0.5 text-body">
        {links.map((link) =>
          link.href === '/approvals' ? (
            <ApprovalsItem
              key={link.href}
              link={link}
              current={isCurrent(pathname, link.href)}
              userId={userId}
            />
          ) : (
            <Item
              key={link.href}
              link={link}
              current={isCurrent(pathname, link.href)}
              count={null}
            />
          ),
        )}
      </ul>
    </nav>
  );
}
