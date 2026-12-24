import { afterEach, describe, expect, it, vi } from 'vitest';

import { announceSignOut, onSignOutElsewhere } from './session-channel';

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('the sign-out channel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tells the other tabs of this browser, with nothing about the person in the message', async () => {
    const heard: unknown[] = [];
    const raw = new BroadcastChannel('caselens-auth');
    raw.onmessage = (event: MessageEvent) => heard.push(event.data);
    const other = vi.fn();
    const stop = onSignOutElsewhere(other);

    announceSignOut();
    await settle();

    expect(other).toHaveBeenCalledOnce();
    expect(heard).toEqual(['signed-out']);
    stop();
    raw.close();
  });

  it('ignores any other message on the channel, and stops listening when asked', async () => {
    const other = vi.fn();
    const stop = onSignOutElsewhere(other);
    const sender = new BroadcastChannel('caselens-auth');

    sender.postMessage({ type: 'signed-out', userId: 'someone' });
    sender.postMessage('signed-in');
    await settle();
    stop();
    sender.postMessage('signed-out');
    await settle();

    expect(other).not.toHaveBeenCalled();
    sender.close();
  });

  it('does nothing, and throws nothing, in a browser without BroadcastChannel', () => {
    vi.stubGlobal('BroadcastChannel', undefined);

    expect(() => {
      announceSignOut();
      onSignOutElsewhere(vi.fn())();
    }).not.toThrow();
  });
});
