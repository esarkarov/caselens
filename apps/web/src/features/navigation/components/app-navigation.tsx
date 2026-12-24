'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { ROLE_LABELS } from '@/shared/lib/role-labels';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { linksFor } from '../links';
import { useMe } from '../queries';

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
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body">
            {links.map((link) => (
              <li key={link.href}>
                <Link
                  className={`font-medium text-ink underline-offset-4 hover:text-accent hover:underline aria-[current=page]:text-accent aria-[current=page]:underline aria-[current=page]:decoration-2 ${FOCUS_RING}`}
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
      <p className="text-label text-ink2">
        {organization.name} · {ROLE_LABELS[principal.role]}
      </p>
    </div>
  );
}
