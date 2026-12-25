const ONE_YEAR_SECONDS = 31_536_000;

/**
 * The `document.cookie` assignment for a display preference: a year, the whole site, same-site lax,
 * Secure over https. `null` deletes it. Such a cookie takes part in no authorization decision.
 */
export function preferenceCookie(name: string, value: string | null, secure: boolean): string {
  const maxAge = value === null ? 0 : ONE_YEAR_SECONDS;
  return `${name}=${value ?? ''}; Path=/; SameSite=Lax; Max-Age=${String(maxAge)}${secure ? '; Secure' : ''}`;
}
