import type { JsonObject, JsonValue } from '@caselens/contracts';
import { useCallback } from 'react';

import { useHost } from '../context';
import { utcDay } from '../format';
import { useAsync, type AsyncState } from './use-async';

/** The one row of the order that a view refers to; null without a reference or without a row. */
export function useOrder(orderDatasetId: string | undefined): AsyncState<JsonObject | null> {
  const { loadDatasetPage } = useHost();
  const load = useCallback(
    async () =>
      orderDatasetId === undefined
        ? null
        : ((await loadDatasetPage(orderDatasetId, null, 1)).items[0]?.row ?? null),
    [loadDatasetPage, orderDatasetId],
  );
  return useAsync(load);
}

export interface Delay {
  readonly promisedDay: string;
  readonly deliveredDay: string;
  /** The server's number. Nothing here counts days. */
  readonly calendarDaysLate: number;
}

export const wholeNumber = (value: JsonValue | undefined): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Null unless the server counted a delay and both dates of the order agree with one. */
export function delayOf(order: JsonObject): Delay | null {
  const promisedDay = utcDay(order.promisedBy);
  const deliveredDay = utcDay(order.deliveredAt);
  const calendarDaysLate = wholeNumber(order.calendarDaysLate);
  if (promisedDay === null || deliveredDay === null || deliveredDay <= promisedDay) return null;
  return calendarDaysLate === null || calendarDaysLate === 0
    ? null
    : { promisedDay, deliveredDay, calendarDaysLate };
}

export const calendarDays = (count: number): string =>
  `${String(count)} calendar ${count === 1 ? 'day' : 'days'}`;
