import type { LogEntry, SurfaceOrigin } from '@caselens/contracts';
import { createSurfaceStore, type SurfaceStore } from '@caselens/renderer';

export type ReplayedSurface =
  | { readonly kind: 'none' }
  /** A change is missing or does not fit, so the view cannot be shown as it was. */
  | { readonly kind: 'unknown' }
  | { readonly kind: 'shown'; readonly store: SurfaceStore; readonly origin: SurfaceOrigin };

/** The case view as it was once event `seq` had happened, rebuilt from its last full version. */
export function surfaceAt(entries: readonly LogEntry[], seq: number): ReplayedSurface {
  const past = entries.filter((entry) => entry.seq <= seq);
  const start = past.findLastIndex(({ event }) => event.type === 'surface.snapshot');
  const changes = past.slice(start + 1).filter(({ event }) => event.type === 'surface.patch');
  const full = past[start]?.event;
  if (full?.type !== 'surface.snapshot') {
    return changes.length === 0 ? { kind: 'none' } : { kind: 'unknown' };
  }
  try {
    const store = createSurfaceStore(full.payload.surface);
    for (const { event } of changes) {
      if (event.type !== 'surface.patch') continue;
      if (store.apply(event.payload.patch).rev !== event.payload.rev) return { kind: 'unknown' };
    }
    // A patch never changes who made the view; an API that sent no origin claims nothing.
    return { kind: 'shown', store, origin: full.payload.origin ?? 'unknown' };
  } catch {
    return { kind: 'unknown' };
  }
}
