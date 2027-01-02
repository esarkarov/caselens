'use client';

import type { Role, UsageQuery, UsageResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { SearchX } from 'lucide-react';
import { useId, useRef, useState, useSyncExternalStore, type RefObject } from 'react';

import { meQuery } from '@/entities/person';
import { ApiError, isFinalAnswer, keepsContent } from '@/shared/api-client';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { EmptyState } from '@/shared/ui/empty-state';
import { FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { Message } from '@/shared/ui/message';
import { RequestProblem } from '@/shared/ui/request-problem';
import { Skeleton, SkeletonLine } from '@/shared/ui/skeleton';
import { UpdatingBeside } from '@/shared/ui/updating';
import { titleAndDetail } from '@/shared/utils/title-and-detail';
import { formatUtcDate } from '@/shared/utils/utc-time';

import { usageQuery } from '../api/usage';
import { UsageRange, type DayRange } from '../schemas/day-range';
import { NOT_COMPLETE, testRunWords, usageByDay } from '../utils/usage-cost';
import { dayRangeOf, defaultRange } from '../utils/usage-range';
import { utcDay } from '../utils/utc-day';
import { CostChart } from './cost-chart';
import { UsageRangeForm } from './usage-range-form';
import { METRIC, METRICS, SUMS, UsageList, UsageTable, count } from './usage-rows';
import { UsageFormSkeleton, UsageSkeleton } from './usage-skeleton';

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

const STATUS = 'text-body text-ink2';

/** With room for the longer sentence of the answer, which needs more lines on a narrow page. */
const Loading = () => (
  <span className="seen-after-a-moment block max-lg:min-h-[2lh] max-[480px]:min-h-[3lh]">
    Loading usage…
  </span>
);

function Answer({ usage, days }: Readonly<{ usage: UsageResponse; days: DayRange }>) {
  const { length } = usage.rows;
  if (length === 0) {
    return (
      <EmptyState icon={SearchX} detail="Choose other days to see their usage.">
        No run was started {rangeWords(days)}.
      </EmptyState>
    );
  }
  const rows = length === 1 ? '1 row' : `${count(length)} rows`;
  return `${rows} for the runs started ${rangeWords(days)}, oldest day first. Every row of these days is shown.`;
}

interface SummaryProps {
  readonly usage: UsageResponse;
  readonly days: DayRange;
  readonly updating: boolean;
}

function Summary({ usage, days, updating }: SummaryProps) {
  const headingId = useId();
  const { totals } = usage;
  const testRuns = testRunWords(totals);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <div className="flex items-center">
        <h2 id={headingId} className="text-view-heading">
          Summary
        </h2>
        {updating ? <UpdatingBeside /> : null}
      </div>
      <p className="text-body text-ink2">For the runs started {rangeWords(days)}.</p>
      <dl className={METRICS}>
        {SUMS.map(({ label, words, summary }) => {
          const { amount, detail } = summary?.(totals) ?? { amount: words(totals), detail: null };
          return (
            <div key={label} className={METRIC}>
              <dt className="text-label text-ink2">{label}</dt>
              <dd className="text-view-heading wrap-anywhere">
                {amount}
                {detail === null ? null : <span className="text-body font-normal"> {detail}</span>}
              </dd>
            </div>
          );
        })}
      </dl>
      {testRuns === null ? null : <p className="text-body text-ink2">{testRuns}</p>}
      {totals.costMicros === null && totals.runsWithoutCost === undefined ? (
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

/** On a phone the sentence about the role can need a second line, so there it has room for two. */
const Introduction = ({
  role,
  pending,
}: Readonly<{ role: Role | undefined; pending: boolean }>) => (
  <div className="flex flex-col gap-2">
    <div className="text-body max-[480px]:min-h-[2lh]">
      {pending ? (
        <Skeleton>
          <SkeletonLine className="w-80" />
        </Skeleton>
      ) : (
        <p>{scopeWords(role)}</p>
      )}
    </div>
    <p className="text-body text-ink2">
      The cost is an estimate in US dollars, from the model prices the server is configured with.
      The bill of the model provider decides. Days are UTC days, and a run counts on the day it
      started.
      {role === 'admin' ? ' Administrators see counts and costs only, never case content.' : ''}
    </p>
  </div>
);

interface ProblemProps {
  readonly error: Error;
  readonly kept: boolean;
  readonly retrying: boolean;
  readonly onRetry: () => void;
  readonly focusAfter: RefObject<HTMLElement | null>;
}

function Problem({ error, ...retry }: ProblemProps) {
  if (error instanceof ApiError && error.status === 400) {
    const reason =
      error.issues[0]?.message ?? 'The server did not accept these days. Choose fewer days.';
    return <Message tone="problem" {...titleAndDetail(reason)} live={{ role: 'alert' }} />;
  }
  if (isFinalAnswer(error)) return <RequestProblem error={error} />;
  const missing = retry.kept
    ? 'The usage could not be refreshed, so these numbers may be out of date.'
    : 'The usage could not be loaded.';
  return <RequestProblem error={error} retry={{ missing, ...retry }} />;
}

/**
 * The starting days come from the browser's clock only after hydration, so the server's render
 * and the first browser render agree even when they fall on two sides of UTC midnight.
 */
export function UsageReport() {
  const today = useSyncExternalStore(subscribeToNothing, browserToday, noDayOnTheServer);
  if (today === null) {
    return (
      <div className="flex flex-col gap-6">
        <Introduction role={undefined} pending />
        <UsageFormSkeleton />
        <div role="status" aria-label="Usage" className={STATUS}>
          <Loading />
        </div>
        <UsageSkeleton />
      </div>
    );
  }
  return <UsageReportFrom start={startingQuery(today)} />;
}

function UsageReportFrom({ start }: Readonly<{ start: UsageQuery }>) {
  const [query, setQuery] = useState<UsageQuery>(start);
  const me = useQuery(meQuery());
  const usage = useQuery(usageQuery(query));
  const status = useRef<HTMLDivElement>(null);
  const days = dayRangeOf(query);
  const role = me.data?.principal.role;

  if (usage.error instanceof ApiError && usage.error.status === 403) {
    return (
      <RequestProblem
        error={usage.error}
        words={{
          403: {
            title: 'Usage is not available for your role.',
            detail: 'An administrator can change your role.',
          },
        }}
      />
    );
  }

  const shown = keepsContent(usage.error) ? usage.data : undefined;
  // While nothing is there and the days are read again, the last problem is no longer the answer.
  const problem = shown === undefined && usage.isFetching ? null : usage.error;
  const loading = shown === undefined && problem === null;
  const apply = (next: UsageQuery) => {
    setQuery(next);
    status.current?.focus();
  };

  return (
    <div className="flex flex-col gap-6">
      <Introduction role={role} pending={me.isPending} />
      <UsageRangeForm initial={days} onApply={apply} />
      {/* Empty after a failure, whose own sentence is enough; it then takes no space either. */}
      <div
        ref={status}
        tabIndex={-1}
        role="status"
        aria-label="Usage"
        className={`${STATUS} empty:-mb-6 empty:outline-none ${FOCUS_RING_ANY}`}
      >
        {loading ? <Loading /> : shown === undefined ? null : <Answer usage={shown} days={days} />}
      </div>
      {loading ? <UsageSkeleton /> : null}
      {problem ? (
        <Problem
          error={problem}
          kept={shown !== undefined}
          retrying={usage.isFetching}
          onRetry={() => {
            if (shown === undefined) status.current?.focus();
            // A second fast click joins the request of the first.
            void usage.refetch({ cancelRefetch: false });
          }}
          focusAfter={status}
        />
      ) : null}
      {shown === undefined || shown.rows.length === 0 ? null : (
        <>
          <Summary usage={shown} days={days} updating={usage.isFetching && !problem} />
          <CostChart days={usageByDay(shown.rows)} range={days} />
          <Rows usage={shown} />
        </>
      )}
    </div>
  );
}
