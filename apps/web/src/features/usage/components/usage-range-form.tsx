'use client';

import type { UsageQuery } from '@caselens/contracts';
import { useId, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';

import { toUsageQuery, type DayRange } from '../usage-range';

const INPUT =
  'rounded-md border border-slate-400 px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800';

export interface UsageRangeFormProps {
  readonly initial: DayRange;
  readonly onApply: (query: UsageQuery) => void;
}

export function UsageRangeForm({ initial, onApply }: UsageRangeFormProps) {
  const [fields, setFields] = useState<DayRange>(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const checked = toUsageQuery(fields);
    if (checked.ok) {
      setProblem(null);
      onApply(checked.query);
    } else {
      setProblem(checked.problem);
    }
  };

  return (
    <form
      aria-label="Choose the days"
      noValidate
      onSubmit={submit}
      className="flex flex-wrap items-end gap-4 text-sm"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-from`} className="font-medium">
          First day (UTC)
        </label>
        <input
          id={`${id}-from`}
          type="date"
          className={INPUT}
          value={fields.from}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          onChange={(event) => {
            setFields((current) => ({ ...current, from: event.target.value }));
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-through`} className="font-medium">
          Last day (UTC, included)
        </label>
        <input
          id={`${id}-through`}
          type="date"
          className={INPUT}
          value={fields.through}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          onChange={(event) => {
            setFields((current) => ({ ...current, through: event.target.value }));
          }}
        />
      </div>
      <Button type="submit">Show usage</Button>
      {problem === null ? null : (
        <p id={`${id}-problem`} role="alert" className="basis-full">
          {problem}
        </p>
      )}
    </form>
  );
}
