'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { useMe } from '@/features/navigation';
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
        className="rounded border border-teal-800 px-3 py-1 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 aria-pressed:bg-teal-800 aria-pressed:text-white"
      >
        Assigned to me
      </button>
      <p role="status" className="text-sm text-slate-700">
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
    <p className="text-sm text-slate-700">
      As a tier 1 agent you see only the cases assigned to you.
    </p>
  ) : null;

  const body = (() => {
    if (waitingForMe && me.error) return <RequestProblem error={me.error} />;
    if (cases.error) return <RequestProblem error={cases.error} />;
    if (!cases.data) return <p className="text-sm text-slate-700">Loading cases…</p>;
    if (cases.data.items.length === 0) {
      return (
        <p className="text-sm text-slate-700">
          {assignee === null ? 'There are no cases for you.' : 'No case is assigned to you.'}
        </p>
      );
    }
    return (
      <ul
        aria-label={assignee === null ? 'Cases' : 'Cases assigned to you'}
        className="flex flex-col divide-y divide-slate-200"
      >
        {cases.data.items.map((item) => (
          <li key={item.id} className="py-3">
            <Link className="font-medium underline" href={`/cases/${item.id}`}>
              {item.externalRef}: {item.subject}
            </Link>
            <p className="text-sm text-slate-700">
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
