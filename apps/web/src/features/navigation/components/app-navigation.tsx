'use client';

import type { Role } from '@caselens/contracts';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { linksFor } from '../links';
import { useMe } from '../queries';

const ROLE_LABELS: Readonly<Record<Role, string>> = {
  tier1: 'Tier 1 agent',
  tier2: 'Tier 2 agent',
  manager: 'Manager',
  admin: 'Administrator',
};

const isCurrent = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** Lists only the routes the signed-in role can use; signed out or failing, it lists none. */
export function AppNavigation() {
  const me = useMe();
  const pathname = usePathname();
  if (!me.data) return null;
  const { principal, organization } = me.data;
  const links = linksFor(principal.role);

  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      {links.length === 0 ? null : (
        <nav aria-label="Main">
          <ul className="flex gap-4 text-sm">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  className="font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 aria-[current=page]:underline"
                  href={link.href}
                  aria-current={isCurrent(pathname, link.href) ? 'page' : undefined}
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <p className="text-sm text-slate-700">
        {organization.name} · {ROLE_LABELS[principal.role]}
      </p>
    </div>
  );
}
