import { describe, expect, it, vi } from 'vitest';

import { createSessionControl } from './create-session-control';

function setup({ signingOut = false } = {}) {
  const deps = { end: vi.fn(), announceSignOut: vi.fn(), isSigningOut: () => signingOut };
  return { ...deps, owned: createSessionControl(deps) };
}

describe('createSessionControl', () => {
  it('tells the other tabs once, however often the sign-out is confirmed', () => {
    const { end, announceSignOut, owned } = setup();

    owned.control.signedOut();
    owned.control.signedOut();

    expect(announceSignOut).toHaveBeenCalledOnce();
    expect(end.mock.calls).toEqual([['signed_out'], ['signed_out']]);
  });

  it('tells the other tabs before it ends the session, because the page leaves then', () => {
    const { end, announceSignOut, owned } = setup();

    owned.control.signedOut();

    expect(announceSignOut).toHaveBeenCalledBefore(end);
  });

  it('takes a 401 as the answer to a waiting sign-out, and its late answer adds nothing', () => {
    const { end, announceSignOut, owned } = setup({ signingOut: true });
    owned.confirm();

    owned.control.lost();
    expect(end.mock.calls).toEqual([['signed_out']]);
    owned.control.signedOut();

    expect(announceSignOut).toHaveBeenCalledOnce();
  });

  const userId = globalThis.crypto.randomUUID();
  it.each<readonly [string, (owned: ReturnType<typeof createSessionControl>) => void, string]>([
    [
      'an answered request',
      (owned) => {
        owned.confirm();
      },
      'ended',
    ],
    [
      'a known person',
      (owned) => {
        owned.remember(userId);
      },
      'ended',
    ],
    ['nobody', () => undefined, 'not_signed_in'],
  ])('after a 401 with %s ends without telling the other tabs', (_who, before, reason) => {
    const { end, announceSignOut, owned } = setup();
    before(owned);

    owned.control.lost();

    expect(end).toHaveBeenCalledExactlyOnceWith(reason);
    expect(announceSignOut).not.toHaveBeenCalled();
  });

  it('knows only the person it was told of last', () => {
    const { owned } = setup();
    expect(owned.isSameUser(userId)).toBe(false);

    owned.remember(userId);

    expect(owned.isSameUser(userId)).toBe(true);
    expect(owned.isSameUser(globalThis.crypto.randomUUID())).toBe(false);
  });

  it('keeps a mark for unsent text until its own holder lets go', () => {
    const { control } = setup().owned;
    const letGo = control.holdUnsent();
    const letGoOther = control.holdUnsent();

    letGo();
    letGo();
    expect(control.hasUnsent()).toBe(true);
    letGoOther();

    expect(control.hasUnsent()).toBe(false);
  });
});
