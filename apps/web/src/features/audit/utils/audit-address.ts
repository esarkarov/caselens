import { ListAuditQuery } from '@caselens/contracts';

import type { AuditFilter } from '../models/audit-filter';

const KEYS = [
  'type',
  'actor',
  'sessionId',
  'from',
  'to',
] as const satisfies readonly (keyof AuditFilter)[];

/** The filters an address holds; a value the server would refuse is left out. */
export function filterOf(search: Pick<URLSearchParams, 'get'>): AuditFilter {
  return Object.fromEntries(
    KEYS.flatMap((key) => {
      const value = search.get(key);
      return value !== null && ListAuditQuery.shape[key].safeParse(value).success
        ? [[key, value]]
        : [];
    }),
  );
}

export function auditAddress(filter: AuditFilter): string {
  const search = new URLSearchParams(
    KEYS.flatMap((key) => {
      const value = filter[key];
      return value === undefined ? [] : [[key, value]];
    }),
  ).toString();
  return search === '' ? '/audit' : `/audit?${search}`;
}
