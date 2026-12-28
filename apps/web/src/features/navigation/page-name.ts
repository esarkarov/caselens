import { PRODUCT_TITLE } from '@/shared/utils/document-title';

import { NAVIGATION_LINKS } from './links';

/** A case page and its log mark "Cases". */
export const isCurrent = (pathname: string, href: string): boolean =>
  pathname === href || pathname.startsWith(`${href}/`);

/** The name in the phone's top bar before a page says more, such as a case reference. */
export function pageName(pathname: string): string {
  const link = NAVIGATION_LINKS.find(({ href }) => href === pathname);
  if (link) return link.label;
  if (/^\/cases\/[^/]+\/log$/.test(pathname)) return 'Log and replay';
  if (/^\/cases\/[^/]+$/.test(pathname)) return 'Case';
  return PRODUCT_TITLE;
}
