'use client';

import type { Role, UsageQuery, UsageResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState, useSyncExternalStore } from 'react';

import { useMe } from '@/features/navigation';
import { ApiError } from '@/shared/api-client';
import { formatUtcDate } from '@/shared/lib/utc-time';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';

import { usageQuery } from '../queries';
import { dayRangeOf, defaultRange, toUsageQuery, utcDay, type DayRange } from '../usage-range';
import { UsageRangeForm } from './usage-range-form';

const NO_COST = 'Cost not available for some runs';

const count = (value: number) => value.toLocaleString('en');

/** Exact: the digits of the integer are placed, never divided as a float. */
export function costWords(micros: number | null): string {
  if (micros === null) return NO_COST;
  const digits = String(micros).padStart(7, '0');
  return `${count(Number(digits.slice(0, -6)))}.${digits.slice(-6)}`;
}

const scopeWords = (role: Role | undefined): string => {
  switch (role) {
    case 'tier1':
    case 'tier2':
      return 'Your usage: the runs you started.';
    case 'manager':
    case 'admin':
      return 'Organization usage: the runs every member started.';
    case undefined:
      return 'Usage.';
  }
};

const rangeWords = ({ from, through }: DayRange) =>
  from === through
    ? `on ${formatUtcDate(from)}`
    : `from ${formatUtcDate(from)} to ${formatUtcDate(through)}, both included`;

function statusWords(usage: UsageResponse | undefined, failed: boolean, days: DayRange): string {
  if (usage === undefined) return failed ? 'No usage is shown.' : 'Loading usage…';
  const { length } = usage.rows;
  if (length === 0) return `No run was started ${rangeWords(days)}.`;
  const rows = length === 1 ? '1 row' : `${count(length)} rows`;
  return `${rows} for the runs started ${rangeWords(days)}, oldest day first. Every row of these days is shown.`;
}

function refusal(error: ApiError): string | null {
  if (error.status === 403) return 'Usage is not available for your role.';
  if (error.status === 400) {
    return error.issues[0]?.message ?? 'The server did not accept these days. Choose fewer days.';
  }
  return null;
}

function UsageTable({ usage }: Readonly<{ usage: UsageResponse }>) {
  const { rows, totals } = usage;
  return (
    <ScrollRegion label="Usage per person and UTC day">
      <table className={TABLE}>
        <caption className="sr-only">Usage per person and UTC day</caption>
        <thead>
          <tr className={TABLE_HEAD_ROW}>
            <th scope="col" className="py-2 pr-4">
              Day (UTC)
            </th>
            <th scope="col" className="py-2 pr-4">
              Person
            </th>
            <th scope="col" className="py-2 pr-4 text-right">
              Runs
            </th>
            <th scope="col" className="py-2 pr-4 text-right">
              Input tokens
            </th>
            <th scope="col" className="py-2 pr-4 text-right">
              Output tokens
            </th>
            <th scope="col" className="py-2 text-right">
              Estimated cost (price units)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.day} ${row.userId}`} className={TABLE_ROW}>
              <th scope="row" className="py-2 pr-4 font-normal">
                <time dateTime={row.day}>{formatUtcDate(row.day)}</time>
              </th>
              <td className="py-2 pr-4">{row.name}</td>
              <td className="py-2 pr-4 text-right">{count(row.runs)}</td>
              <td className="py-2 pr-4 text-right">{count(row.inputTokens)}</td>
              <td className="py-2 pr-4 text-right">{count(row.outputTokens)}</td>
              <td className="py-2 text-right">{costWords(row.costMicros)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <th scope="row" colSpan={2} className="py-2 pr-4">
              Total
            </th>
            <td className="py-2 pr-4 text-right">{count(totals.runs)}</td>
            <td className="py-2 pr-4 text-right">{count(totals.inputTokens)}</td>
            <td className="py-2 pr-4 text-right">{count(totals.outputTokens)}</td>
            <td className="py-2 text-right">{costWords(totals.costMicros)}</td>
          </tr>
        </tfoot>
      </table>
    </ScrollRegion>
  );
}

function startingQuery(today: string): UsageQuery {
  const checked = toUsageQuery(defaultRange(new Date(`${today}T00:00:00.000Z`)));
  if (!checked.ok) throw new Error('The default usage range is not valid');
  return checked.query;
}

const subscribeToNothing = () => () => undefined;
const browserToday = () => utcDay(new Date());
const noDayOnTheServer = () => null;

/**
 * The starting days come from the browser's clock only after hydration, so the server's render
 * and the first browser render agree even when they fall on two sides of UTC midnight.
 */
export function UsageReport() {
  const today = useSyncExternalStore(subscribeToNothing, browserToday, noDayOnTheServer);
  if (today === null) {
    return (
      <p role="status" aria-label="Usage" className="text-body text-ink2">
        Loading usage…
      </p>
    );
  }
  return <UsageReportFrom start={startingQuery(today)} />;
}

function UsageReportFrom({ start }: Readonly<{ start: UsageQuery }>) {
  const [query, setQuery] = useState<UsageQuery>(start);
  const me = useMe();
  const usage = useQuery(usageQuery(query));
  const status = useRef<HTMLParagraphElement>(null);
  const days = dayRangeOf(query);
  const role = me.data?.principal.role;

  const refused = usage.error instanceof ApiError ? refusal(usage.error) : null;
  if (usage.error instanceof ApiError && usage.error.status === 403) {
    return (
      <p role="alert" className="text-body">
        {refused}
      </p>
    );
  }

  const shown = usage.error ? undefined : usage.data;
  const apply = (next: UsageQuery) => {
    setQuery(next);
    status.current?.focus();
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-body">{scopeWords(role)}</p>
      <p className="text-body text-ink2">
        Days are UTC days, and a run counts on the day it started. Costs are estimates in the price
        unit the server is configured with; no currency is recorded.
        {role === 'admin' ? ' Administrators see counts and costs only, never case content.' : ''}
      </p>
      <UsageRangeForm initial={days} onApply={apply} />
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        aria-label="Usage"
        className={`text-body text-ink2 ${FOCUS_RING_ANY}`}
      >
        {statusWords(shown, usage.isError, days)}
      </p>
      {usage.error ? (
        refused === null ? (
          <RequestProblem error={usage.error} />
        ) : (
          <p role="alert" className="text-body">
            {refused}
          </p>
        )
      ) : null}
      {shown === undefined || shown.rows.length === 0 ? null : (
        <>
          <UsageTable usage={shown} />
          {shown.totals.costMicros === null ? (
            <p className="text-body text-ink2">
              “{NO_COST}” means that at least one run of that row, or of the total, has no recorded
              cost, so a partial sum is not shown as the cost.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
