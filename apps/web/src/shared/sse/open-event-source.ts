import type { EventSourceLike } from '@caselens/renderer';

import { API_BASE_PATH, type ApiPath } from '@/shared/api-client';

const SOURCE_CLOSED = 2;

const opened = new Set<EventSourceLike>();

/** The only place the web app creates an `EventSource` (ADR 0009). Same origin, so it has cookies. */
export function openEventSource(path: ApiPath): EventSourceLike {
  for (const source of opened) if (source.readyState === SOURCE_CLOSED) opened.delete(source);
  const source = new EventSource(`${API_BASE_PATH}${path}`);
  opened.add(source);
  return source;
}

/** Closes every stream this page still has open: the session it was opened with has ended. */
export function closeEventSources(): void {
  for (const source of opened) if (source.readyState !== SOURCE_CLOSED) source.close();
  opened.clear();
}
