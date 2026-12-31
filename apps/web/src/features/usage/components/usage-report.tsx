'use client';

import type { Role, UsageQuery, UsageResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState, useSyncExternalStore } from 'react';

import { meQuery } from '@/entities/person';
import { ApiError, isFinalAnswer } from '@/shared/api-client';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { LoadingRows } from '@/shared/ui/loading-rows';
import { RequestProblem } from '@/shared/ui/request-problem';
import { formatUtcDate } from '@/shared/utils/utc-time';

import { usageQuery } from '../api/usage';
import { UsageRange, type DayRange } from '../schemas/day-range';
import { NOT_COMPLETE, usageByDay } from '../utils/usage-cost';
import { dayRangeOf, defaultRange } from '../utils/usage-range';
import { utcDay } from '../utils/utc-day';
import { CostChart } from './cost-chart';
import { UsageRangeForm } from './usage-range-form';
import { SUMS, UsageList, UsageTable, count } from './usage-rows';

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

const LOADING = 'Loading usage…';

function answerWords(usage: UsageResponse, days: DayRange): string {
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

function Summary({ usage, days }: Readonly<{ usage: UsageResponse; days: DayRange }>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-view-heading">
        Summary
      </h2>
      <p className="text-body text-ink2">For the runs started {rangeWords(days)}.</p>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-4 min-[760px]:grid-cols-4">
        {SUMS.map(({ label, words }) => (
          <div key={label} className="flex flex-col border-t-[1.5px] border-field pt-2">
            <dt className="text-label text-ink2">{label}</dt>
            <dd className="text-view-heading wrap-anywhere">{words(usage.totals)}</dd>
          </div>
        ))}
      </dl>
      {usage.totals.costMicros === null ? (
        <p className="text-body text-ink2">
          “{NOT_COMPLETE}”: at least one run has no recorded cost. The server does not say how many,
          so the sum of the others is not shown as the cost.
        </p>
      ) : null}
    </section>
  );
}

function Rows({ usage }: Readonly<{ usage: UsageResponse }>) {
  const headingId = useId();
  const wide = useMinWidth('760px');
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-view-heading">
        By day and person
      </h2>
      {wide ? <UsageTable usage={usage} /> : <UsageList usage={usage} />}
    </section>
  );
}

const startingQuery = (today: string): UsageQuery =>
  UsageRange.parse(defaultRange(new Date(`${today}T00:00:00.000Z`)));

const subscribeToNothing = () => () => undefined;
const browserToday = () => utcDay(new Date());
const noDayOnTheServer = () => null;

/**
 * On a phone the sentence about the role can need a second line and would push the bars down, so
 * there they are drawn once it is known.
 */
const Bars = ({ roleKnown }: Readonly<{ roleKnown: boolean }>) => (
  <div aria-hidden="true" className={roleKnown ? undefined : 'max-[480px]:invisible'}>
    <LoadingRows />
  </div>
);

/**
 * The starting days come from the browser's clock only after hydration, so the server's render
 * and the first browser render agree even when they fall on two sides of UTC midnight.
 */
export function UsageReport() {
  const today = useSyncExternalStore(subscribeToNothing, browserToday, noDayOnTheServer);
  if (today === null) {
    return (
      <div className="flex flex-col gap-6">
        <p role="status" aria-label="Usage" className="text-body text-ink2">
          {LOADING}
        </p>
        <Bars roleKnown={false} />
      </div>
    );
  }
  return <UsageReportFrom start={startingQuery(today)} />;
}

function UsageReportFrom({ start }: Readonly<{ start: UsageQuery }>) {
  const [query, setQuery] = useState<UsageQuery>(start);
  const me = useQuery(meQuery());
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
  // While the days are read again, the last problem is no longer the answer.
  const problem = usage.isFetching ? null : usage.error;
  const loading = shown === undefined && problem === null;
  const apply = (next: UsageQuery) => {
    setQuery(next);
    status.current?.focus();
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <p className="text-body">{scopeWords(role)}</p>
        <p className="text-body text-ink2">
          The cost is an estimate in US dollars, from the model prices the server is configured
          with. The bill of the model provider decides. Days are UTC days, and a run counts on the
          day it started.
          {role === 'admin' ? ' Administrators see counts and costs only, never case content.' : ''}
        </p>
      </div>
      <UsageRangeForm initial={days} onApply={apply} />
      {/* Empty after a failure, whose own sentence is enough; it then takes no space either. */}
      <p
        ref={status}
        tabIndex={-1}
        role="status"
        aria-label="Usage"
        className={`text-body text-ink2 empty:-mb-6 empty:outline-none ${FOCUS_RING_ANY}`}
      >
        {loading ? LOADING : shown === undefined ? null : answerWords(shown, days)}
      </p>
      {loading ? <Bars roleKnown={!me.isPending} /> : null}
      {problem ? (
        refused === null ? (
          <RequestProblem
            error={problem}
            {...(isFinalAnswer(problem)
              ? {}
              : {
                  retry: {
                    missing: 'The usage could not be loaded.',
                    onRetry: () => {
                      status.current?.focus();
                      void usage.refetch();
                    },
                  },
                })}
          />
        ) : (
          <p role="alert" className="text-body">
            {refused}
          </p>
        )
      ) : null}
      {shown === undefined || shown.rows.length === 0 ? null : (
        <>
          <Summary usage={shown} days={days} />
          <CostChart days={usageByDay(shown.rows)} range={days} />
          <Rows usage={shown} />
        </>
      )}
    </div>
  );
}
