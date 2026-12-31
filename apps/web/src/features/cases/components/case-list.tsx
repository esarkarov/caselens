'use client';

import type { ListCasesResponse } from '@caselens/contracts';
import { useQuery } from '@tanstack/react-query';
import { Inbox, SearchX } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, type ReactNode, type Ref } from 'react';

import { casesQuery } from '@/entities/case';
import { meQuery } from '@/entities/person';
import { isFinalAnswer, isUnauthenticated } from '@/shared/api-client';
import { CASE_STATUS_WORDS } from '@/shared/constants/case-words';
import { useMinWidth } from '@/shared/hooks/use-min-width';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';
import { Updating } from '@/shared/ui/updating';

import { CaseListSkeleton } from './case-list-skeleton';
import { CaseCards, CaseTable } from './case-rows';

const ALL_CASES_URL = '/cases';
const ASSIGNED_TO_ME_URL = '/cases?assigned=me';

const STATUS_ORDER = ['open', 'pending', 'resolved', 'closed'] as const;

function AssignedToMeSwitch({ on }: Readonly<{ on: boolean }>) {
  const router = useRouter();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        router.replace(on ? ALL_CASES_URL : ASSIGNED_TO_ME_URL, { scroll: false });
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
function tallyOf({ items, nextCursor }: ListCasesResponse): string {
  if (items.length === 0) return '0 cases';
  const counts = STATUS_ORDER.map((status) => ({
    status,
    count: items.filter((item) => item.status === status).length,
  }))
    .filter(({ count }) => count > 0)
    .map(({ status, count }) => `${String(count)} ${CASE_STATUS_WORDS[status].toLowerCase()}`)
    .join(', ');
  return nextCursor === null ? counts : `Of the ${String(items.length)} cases loaded: ${counts}`;
}

interface HeadProps {
  /** Null while the cases are read for the first time; the status then says that they load. */
  readonly tally: string | null;
  readonly filter: ReactNode;
  readonly updating?: boolean;
}

const Head = ({ tally, filter, updating = false }: HeadProps) => (
  <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2">
    <div className="flex min-w-0 grow">
      <p role="status" className="min-h-6 text-body text-ink2">
        {tally ?? <span className="seen-after-a-moment inline-block">Loading cases…</span>}
      </p>
      {/* It gets only what the count leaves: without room for its word it wraps out of sight. */}
      {updating ? (
        <div className="flex h-6 w-0 grow flex-wrap overflow-hidden">
          <span className="h-6 w-px" />
          <Updating className="ml-2 h-6" />
        </div>
      ) : null}
    </div>
    {/* On a phone always a line of its own, or a longer count would push it down. */}
    {filter === null ? null : <div className="max-sm:w-full">{filter}</div>}
  </div>
);

interface FrameProps extends HeadProps {
  /** The place of the list, which holds the focus while the cases are read again. */
  readonly place?: Ref<HTMLDivElement>;
  readonly children: ReactNode;
}

/** One frame for every state, so the switch and the place of the list keep the focus. */
const Frame = ({ place, children, ...head }: FrameProps) => (
  <div className="flex flex-col gap-4">
    <Head {...head} />
    <div ref={place} tabIndex={-1} className={FOCUS_RING}>
      {children}
    </div>
  </div>
);

const FilterSpace = () => <span className="block h-11" />;

/** What stands in the queue's place while the page loads. */
export const CaseListLoading = () => (
  <Frame tally={null} filter={<FilterSpace />}>
    <CaseListSkeleton />
  </Frame>
);

/** Three empty lists that must not be mixed up: filtered, nobody's cases yet, and no case at all. */
function NoCases({
  filtered,
  tier1,
  onClear,
}: Readonly<{ filtered: boolean; tier1: boolean; onClear: () => void }>) {
  if (filtered) {
    return (
      <EmptyState
        icon={SearchX}
        detail="The list shows only the cases assigned to you."
        action={
          <Button variant="outline" size="small" onClick={onClear}>
            Show all cases
          </Button>
        }
      >
        No case is assigned to you.
      </EmptyState>
    );
  }
  return (
    <EmptyState
      icon={Inbox}
      detail={
        tier1
          ? 'A case appears here when it is assigned to you.'
          : 'The cases of your organization appear here.'
      }
    >
      {tier1 ? 'No case is assigned to you.' : 'No case yet.'}
    </EmptyState>
  );
}

/**
 * The case queue. "Assigned to me" lives in the URL (`?assigned=me`) and narrows the list on the
 * server; tier 1 agents already see only their assigned cases, so they get no switch.
 */
export function CaseList() {
  const asked = useSearchParams().get('assigned') === 'me';
  const me = useQuery(meQuery());
  const router = useRouter();
  const place = useRef<HTMLDivElement>(null);
  // The skeleton repeats this width in CSS.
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
  // What the server refused for good, or shows only to a signed-in person, does not stay.
  const kept =
    cases.data !== undefined &&
    !(failed && (isFinalAnswer(failed.error) || isUnauthenticated(failed.error)));
  const problem = failed && (
    <RequestProblem
      error={failed.error}
      {...(isFinalAnswer(failed.error)
        ? {}
        : {
            retry: {
              missing: kept
                ? 'The cases could not be refreshed, so this list may be out of date.'
                : 'The cases could not be loaded.',
              // A second fast click joins the request of the first.
              onRetry: () => void failed.refetch({ cancelRefetch: false }),
              kept,
              retrying: failed.isFetching,
              focusAfter: place,
            },
          })}
    />
  );
  // While nothing is there and it is read again, the last problem is no longer the answer.
  if (failed && !kept && !failed.isFetching) {
    return (
      <Frame tally="" filter={filter ?? <FilterSpace />} place={place}>
        {problem}
      </Frame>
    );
  }
  if (!kept || me.isPending) {
    return (
      <Frame tally={null} filter={filter ?? <FilterSpace />} place={place}>
        <CaseListSkeleton />
      </Frame>
    );
  }

  const { items } = cases.data;
  const Rows = wide ? CaseTable : CaseCards;
  return (
    <Frame
      tally={tallyOf(cases.data)}
      filter={filter}
      updating={cases.isFetching && !failed}
      place={place}
    >
      {problem ? <div className="pb-4">{problem}</div> : null}
      {items.length === 0 ? (
        <NoCases
          filtered={assignee !== null}
          tier1={principal?.role === 'tier1'}
          onClear={() => {
            place.current?.focus();
            router.replace(ALL_CASES_URL, { scroll: false });
          }}
        />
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
