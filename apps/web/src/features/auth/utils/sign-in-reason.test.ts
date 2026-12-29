import { describe, expect, it } from 'vitest';

import { signInAfter, signInNotice } from './sign-in-reason';

describe('sign-in reasons', () => {
  it('names why the person is on the sign-in page, from a fixed list', () => {
    expect(signInNotice('ended')).toBe(
      'Your session ended. Sign in to continue. Text you had not sent was not kept.',
    );
    expect(signInNotice('signed-out')).toBe('You are signed out.');
  });

  it.each([
    ['nothing', undefined],
    ['an empty value', ''],
    ['an unknown value', 'expired'],
    ['a value in another case', 'Ended'],
    ['a value that is printed nowhere', '<b>Your account was locked</b>'],
    ['an inherited name', 'constructor'],
    ['an inherited name', '__proto__'],
    ['a repeated value', ['ended', 'ended']],
  ])('shows nothing for %s', (_, value) => {
    expect(signInNotice(value)).toBeNull();
  });

  it('builds the address the clearing goes to, and its value is on the list', () => {
    expect(signInAfter('ended')).toBe('/sign-in?reason=ended');
    expect(signInAfter('signed_out')).toBe('/sign-in?reason=signed-out');
    for (const reason of ['ended', 'signed_out'] as const) {
      const value = new URL(signInAfter(reason), 'http://localhost').searchParams.get('reason');
      expect(signInNotice(value)).not.toBeNull();
    }
  });

  it('gives no reason when nobody was signed in', () => {
    expect(signInAfter('not_signed_in')).toBe('/sign-in');
  });
});
