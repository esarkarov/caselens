'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { useMe } from '@/features/navigation';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { RequestProblem } from '@/shared/ui/request-problem';

import { useCases } from '../queries';

const words = (value: string) => value.replaceAll('_', ' ');

const ASSIGNED_TO_ME_URL = '/cases?assigned=me';

function AssignedToMeToggle({ on }: Readonly<{ on: boolean }>) {
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        aria-pressed={on}
        onClick={() => {
          router.replace(on ? '/cases' : ASSIGNED_TO_ME_URL, { scroll: false });
        }}
        className={`min-h-8.5 rounded-control border-[1.5px] border-accent bg-raise px-3 text-label font-semibold text-ink hover:border-accenth aria-pressed:bg-accent aria-pressed:text-onacc forced-colors:aria-pressed:underline forced-colors:aria-pressed:decoration-2 ${FOCUS_RING}`}
      >
        Assigned to me
      </button>
      <p role="status" className="text-body text-ink2">
        {on ? 'Showing only the cases assigned to you.' : 'Showing every case you can see.'}
      </p>
    </div>
  );
}

/**
 * The case queue. "Assigned to me" lives in the URL (`?assigned=me`) and narrows the list on the
 * server; tier 1 agents already see only their assigned cases, so they get no toggle.
 */
export function CaseList() {
  const asked = useSearchParams().get('assigned') === 'me';
  const me = useMe();
  const principal = me.data?.principal;
  const canNarrow = principal?.role === 'tier2' || principal?.role === 'manager';
  const waitingForMe = asked && principal === undefined;
  const assignee = asked && canNarrow ? principal.userId : null;
  const cases = useCases(assignee, !waitingForMe);

  const filter = canNarrow ? (
    <AssignedToMeToggle on={asked} />
  ) : principal?.role === 'tier1' ? (
    <p className="text-body text-ink2">As a tier 1 agent you see only the cases assigned to you.</p>
  ) : null;

  const body = (() => {
    if (waitingForMe && me.error) return <RequestProblem error={me.error} />;
    if (cases.error) return <RequestProblem error={cases.error} />;
    if (!cases.data) return <p className="text-body text-ink2">Loading cases…</p>;
    if (cases.data.items.length === 0) {
      return (
        <p className="text-body text-ink2">
          {assignee === null ? 'There are no cases for you.' : 'No case is assigned to you.'}
        </p>
      );
    }
    return (
      <ul
        aria-label={assignee === null ? 'Cases' : 'Cases assigned to you'}
        className="flex flex-col divide-y divide-line"
      >
        {cases.data.items.map((item) => (
          <li key={item.id} className="py-3">
            <Link
              className={`text-queue-subject text-ink underline decoration-1 underline-offset-4 hover:text-accent ${FOCUS_RING}`}
              href={`/cases/${item.id}`}
            >
              {item.externalRef}: {item.subject}
            </Link>
            <p className="text-body text-ink2">
              {words(item.type)} · {item.status}
            </p>
          </li>
        ))}
      </ul>
    );
  })();

  return (
    <div className="flex flex-col gap-4">
      {filter}
      {body}
    </div>
  );
}
