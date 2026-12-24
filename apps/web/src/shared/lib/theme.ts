/**
 * The person's display preference, per browser. It holds no data and takes part in no
 * authorization decision: the root layout reads it only to set `data-theme` on `<html>`.
 */
export type ExplicitTheme = 'light' | 'dark';
export type ThemeChoice = ExplicitTheme | 'system';

export const THEME_COOKIE = 'cl-theme';

const ONE_YEAR_SECONDS = 31_536_000;

/** `light` or `dark`; anything else means "follow the system" and is never written into the page. */
export const explicitTheme = (value: unknown): ExplicitTheme | null =>
  value === 'light' || value === 'dark' ? value : null;

/** The `document.cookie` assignment for a choice; System deletes the cookie. */
export function themeCookie(choice: ThemeChoice, secure: boolean): string {
  const value = choice === 'system' ? '' : choice;
  const maxAge = choice === 'system' ? 0 : ONE_YEAR_SECONDS;
  return `${THEME_COOKIE}=${value}; Path=/; SameSite=Lax; Max-Age=${String(maxAge)}${secure ? '; Secure' : ''}`;
}
