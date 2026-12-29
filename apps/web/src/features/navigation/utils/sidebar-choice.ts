import { preferenceCookie } from '@/shared/utils/preference-cookie';

/**
 * A display preference, per browser, like `cl-theme`. Without it CSS chooses by width: expanded
 * from 1360 px, a rail from 1024 px. Below 1024 px the sidebar is a drawer and the choice is
 * ignored. It takes part in no authorization decision and stays after sign-out.
 */
export type SidebarChoice = 'expanded' | 'rail';

export const SIDEBAR_COOKIE = 'cl-sidebar';

/** `expanded` or `rail`; anything else means no choice and is never written into the page. */
export const sidebarChoice = (value: unknown): SidebarChoice | null =>
  value === 'expanded' || value === 'rail' ? value : null;

export const sidebarCookie = (choice: SidebarChoice, secure: boolean): string =>
  preferenceCookie(SIDEBAR_COOKIE, choice, secure);
