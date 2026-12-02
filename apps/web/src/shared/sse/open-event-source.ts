import type { EventSourceLike } from '@caselens/renderer';

import { API_BASE_PATH, type ApiPath } from '@/shared/api-client';

/** The only place the web app creates an `EventSource` (ADR 0009). Same origin, so it has cookies. */
export function openEventSource(path: ApiPath): EventSourceLike {
  return new EventSource(`${API_BASE_PATH}${path}`);
}
