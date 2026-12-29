import { describe, expect, it } from 'vitest';

import { themeCookie } from '@/shared/utils/theme';

import { SIDEBAR_COOKIE, sidebarChoice, sidebarCookie } from './sidebar-choice';

describe('the sidebar cookie', () => {
  it('is named cl-sidebar', () => {
    expect(SIDEBAR_COOKIE).toBe('cl-sidebar');
  });

  it.each(['expanded', 'rail'] as const)('reads %s as a choice', (value) => {
    expect(sidebarChoice(value)).toBe(value);
  });

  it.each([
    undefined,
    '',
    'Rail',
    'drawer',
    'collapsed',
    'rail ',
    'rail; x=1',
    '"><script>alert(1)</script>',
    42,
    null,
  ])('reads %s as no choice', (value) => {
    expect(sidebarChoice(value)).toBeNull();
  });

  it('is written with the attributes of the theme cookie', () => {
    for (const secure of [false, true]) {
      expect(sidebarCookie('rail', secure)).toBe(
        themeCookie('dark', secure).replace('cl-theme=dark', 'cl-sidebar=rail'),
      );
    }
    expect(sidebarCookie('expanded', false)).toBe(
      'cl-sidebar=expanded; Path=/; SameSite=Lax; Max-Age=31536000',
    );
  });
});
