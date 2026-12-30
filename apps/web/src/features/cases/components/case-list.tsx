'use client';

import type { ListCasesResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

import { casesQuery } from '@/entities/case';
import { meQuery } from '@/entities/person';
import { ApiError } from '@/shared/api-client';
import { CASE_STATUS_WORDS } from '@/shared/constants/case-words';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';

import { CaseCards, CaseTable } from './case-rows';

const ASSIGNED_TO_ME_URL = '/cases?assigned=me';

const STATUS_ORDER = ['open', 'pending', 'resolved', 'closed'] as const;

const LOADING_ROWS = ['a', 'b', 'c', 'd', 'e', 'f'];

function AssignedToMeSwitch({ on }: Readonly<{ on: boolean }>) {
  const router = useRouter();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        router.replace(on ? '/cases' : ASSIGNED_TO_ME_URL, { scroll: false });
      }}
      className={`group/switch inline-flex min-h-11 items-center gap-2.5 rounded-control text-body font-semibold text-ink ${FOCUS_RING}`}
    >
      <span
        aria-hidden="true"
        className="flex h-6 w-10 shrink-0 items-center rounded-full border-[1.5px] border-field bg-raise px-1 group-hover/switch:border-ink group-aria-checked/switch:justify-end group-aria-checked/switch:border-accent group-aria-checked/switch:bg-accent"
      >
        <span className="size-3.5 rounded-full border-[7px] border-field group-aria-checked/switch:border-onacc" />
      </span>
      Assigned to me
      <span aria-hidden="true" className="w-6 text-left font-normal text-ink2">
        {on ? 'On' : 'Off'}
      </span>
    </button>
  );
}

/** Counts the loaded rows only: the API gives no total, so this never claims one. */
function tallyOf({ items, nextCursor }: ListCasesResponse): string | null {
  if (items.length === 0) return null;
  const counts = STATUS_ORDER.map((status) => ({
    status,
    count: items.filter((item) => item.status === status).length,
  }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `${String(count)} ${CASE_STATUS_WORDS[status].toLowerCase()}`)
    .join(', ');
  return nextCursor === null ? counts : `Of the ${String(items.length)} cases loaded: ${counts}`;
}

const Head = ({ tally, filter }: Readonly<{ tally: string | null; filter: ReactNode }>) => (
  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2">
    <p role="status" className="min-h-6 text-body text-ink2">
      {tally}
    </p>
    {filter}
  </div>
);

const LoadingRows = () => (
  <div aria-hidden="true" className="flex flex-col">
    <div className="border-b-2 border-ink min-[760px]:h-9" />
    {LOADING_ROWS.map((row) => (
      <div
        key={row}
        className="flex h-[7.25rem] flex-col justify-center gap-3 border-b border-line min-[760px]:h-15 min-[760px]:flex-row min-[760px]:items-center min-[760px]:justify-start min-[760px]:gap-6 min-[760px]:px-3"
      >
        <span className="h-3.5 w-16 rounded-control bg-line" />
        <span className="h-4 w-3/4 rounded-control bg-line min-[760px]:w-1/2" />
        <span className="h-3.5 w-1/2 rounded-control bg-line min-[760px]:w-1/5" />
      </div>
    ))}
  </div>
);

/** One frame for every state, so the switch stays the same element and keeps the focus. */
const Frame = ({
  tally,
  filter,
  children,
}: Readonly<{ tally: string | null; filter: ReactNode; children: ReactNode }>) => (
  <div className="flex flex-col gap-4">
    <Head tally={tally} filter={filter} />
    {children}
  </div>
);

const LOADING = 'Loading cases…';

const FilterSpace = () => <span className="max-sm:h-11 max-sm:w-full" />;

/** What stands in the queue's place while the page loads. */
export const CaseListLoading = () => (
  <Frame tally={LOADING} filter={<FilterSpace />}>
    <LoadingRows />
  </Frame>
);

const isFinal = (error: unknown) =>
  error instanceof ApiError && [400, 403, 404].includes(error.status);

/**
 * The case queue. "Assigned to me" lives in the URL (`?assigned=me`) and narrows the list on the
 * server; tier 1 agents already see only their assigned cases, so they get no switch.
 */
export function CaseList() {
  const asked = useSearchParams().get('assigned') === 'me';
  const me = useQuery(meQuery());
  // The loading rows repeat this width in CSS.
  const wide = useMinWidth('760px');
  const principal = me.data?.principal;
  const canNarrow = principal?.role === 'tier2' || principal?.role === 'manager';
  const waitingForMe = asked && principal === undefined;
  const assignee = asked && canNarrow ? principal.userId : null;
  const cases = useQuery({ ...casesQuery(assignee), enabled: !waitingForMe });

  const filter = canNarrow ? (
    <AssignedToMeSwitch on={asked} />
  ) : principal?.role === 'tier1' ? (
    <p className="text-body text-ink2">As a tier 1 agent you see only the cases assigned to you.</p>
  ) : null;

  const failed = waitingForMe && me.error ? me : cases.error ? cases : null;
  if (failed) {
    return (
      <Frame tally={null} filter={filter}>
        <RequestProblem
          error={failed.error}
          {...(isFinal(failed.error)
            ? {}
            : {
                retry: {
                  missing: 'The cases could not be loaded.',
                  onRetry: () => void failed.refetch(),
                },
              })}
        />
      </Frame>
    );
  }
  if (!cases.data || me.isPending) {
    return (
      <Frame tally={LOADING} filter={filter ?? <FilterSpace />}>
        <LoadingRows />
      </Frame>
    );
  }

  const { items } = cases.data;
  const onlyMine = assignee !== null || principal?.role === 'tier1';
  const Rows = wide ? CaseTable : CaseCards;
  return (
    <Frame tally={tallyOf(cases.data)} filter={filter}>
      {items.length === 0 ? (
        <p className="border-t-2 border-ink pt-4 text-body text-ink2">
          {onlyMine ? 'No case is assigned to you.' : 'No case yet.'}
        </p>
      ) : (
        <Rows
          label={assignee === null ? 'Cases' : 'Cases assigned to you'}
          cases={items}
          userId={principal?.userId}
        />
      )}
    </Frame>
  );
}
