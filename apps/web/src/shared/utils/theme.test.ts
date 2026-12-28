import { describe, expect, it } from 'vitest';

import { THEME_COOKIE, explicitTheme, themeCookie } from './theme';

describe('the theme cookie', () => {
  it('is named cl-theme', () => {
    expect(THEME_COOKIE).toBe('cl-theme');
  });

  it.each(['light', 'dark'] as const)('accepts %s', (value) => {
    expect(explicitTheme(value)).toBe(value);
  });

  it.each([
    ['nothing', undefined],
    ['an empty value', ''],
    ['system', 'system'],
    ['another case', 'Dark'],
    ['padding', ' dark'],
    ['a second attribute', 'dark; Path=/'],
    ['markup', '"><script>alert(1)</script>'],
    ['an encoded value', 'dark%00'],
    ['a number', 1],
    ['an object', { toString: () => 'dark' }],
  ])('follows the system for %s', (_, value) => {
    expect(explicitTheme(value)).toBeNull();
  });

  it('is written for a year, for the whole site, same-site lax', () => {
    expect(themeCookie('dark', false)).toBe(
      'cl-theme=dark; Path=/; SameSite=Lax; Max-Age=31536000',
    );
    expect(themeCookie('light', false)).toBe(
      'cl-theme=light; Path=/; SameSite=Lax; Max-Age=31536000',
    );
  });

  it('is Secure where the page is served over https', () => {
    expect(themeCookie('dark', true)).toBe(
      'cl-theme=dark; Path=/; SameSite=Lax; Max-Age=31536000; Secure',
    );
  });

  it('is deleted when the person chooses the system', () => {
    expect(themeCookie('system', false)).toBe('cl-theme=; Path=/; SameSite=Lax; Max-Age=0');
    expect(themeCookie('system', true)).toBe('cl-theme=; Path=/; SameSite=Lax; Max-Age=0; Secure');
  });
});
