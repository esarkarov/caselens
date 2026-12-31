import type { Role } from '@caselens/contracts';

export interface NavigationLink {
  readonly href: string;
  readonly label: string;
  /** Roles the route serves; any other role is refused there, so it never sees the link. */
  readonly roles: readonly Role[];
}

export const NAVIGATION_LINKS: readonly NavigationLink[] = [
  { href: '/cases', label: 'Cases', roles: ['tier1', 'tier2', 'manager'] },
  { href: '/approvals', label: 'Approvals', roles: ['tier2', 'manager'] },
  { href: '/policies', label: 'Policies', roles: ['tier1', 'tier2', 'manager', 'admin'] },
  { href: '/audit', label: 'Audit log', roles: ['manager', 'admin'] },
  { href: '/usage', label: 'Usage', roles: ['tier1', 'tier2', 'manager', 'admin'] },
  { href: '/settings', label: 'Settings', roles: ['admin'] },
];

export const linksFor = (role: Role): readonly NavigationLink[] =>
  NAVIGATION_LINKS.filter((link) => link.roles.includes(role));
