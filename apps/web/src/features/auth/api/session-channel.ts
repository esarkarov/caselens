const CHANNEL = 'caselens-auth';
/** The whole message: it names no person, session or page. */
const SIGNED_OUT = 'signed-out';

const available = () => typeof globalThis.BroadcastChannel === 'function';

/** Tells the other tabs of this browser; without `BroadcastChannel` they find out by a request. */
export function announceSignOut(): void {
  if (!available()) return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage(SIGNED_OUT);
  channel.close();
}

export function onSignOutElsewhere(listener: () => void): () => void {
  if (!available()) return () => undefined;
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (event: MessageEvent) => {
    if (event.data === SIGNED_OUT) listener();
  };
  return () => {
    channel.close();
  };
}
