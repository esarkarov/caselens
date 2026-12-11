'use client';

import Link from 'next/link';

import { RequestProblem } from '@/shared/ui/request-problem';

import { useCases } from '../queries';

const words = (value: string) => value.replaceAll('_', ' ');

export function CaseList() {
  const cases = useCases();
  if (cases.error) return <RequestProblem error={cases.error} />;
  if (!cases.data) return <p className="text-sm text-slate-700">Loading cases…</p>;
  if (cases.data.items.length === 0) {
    return <p className="text-sm text-slate-700">There are no cases for you.</p>;
  }
  return (
    <ul aria-label="Cases" className="flex flex-col divide-y divide-slate-200">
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
}
