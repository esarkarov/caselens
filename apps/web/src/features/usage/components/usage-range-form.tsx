'use client';

import type { UsageQuery } from '@caselens/contracts';
import { useId, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';

import { toUsageQuery, type DayRange } from '../utils/usage-range';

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
      className="flex flex-wrap items-end gap-4 text-body"
    >
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-from`} className={FIELD_LABEL}>
          First day (UTC)
        </label>
        <input
          id={`${id}-from`}
          type="date"
          className={FIELD}
          value={fields.from}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          onChange={(event) => {
            setFields((current) => ({ ...current, from: event.target.value }));
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-through`} className={FIELD_LABEL}>
          Last day (UTC, included)
        </label>
        <input
          id={`${id}-through`}
          type="date"
          className={FIELD}
          value={fields.through}
          aria-describedby={problem === null ? undefined : `${id}-problem`}
          onChange={(event) => {
            setFields((current) => ({ ...current, through: event.target.value }));
          }}
        />
      </div>
      <Button type="submit">Show usage</Button>
      {problem === null ? null : (
        <p id={`${id}-problem`} role="alert" className="basis-full text-bad">
          {problem}
        </p>
      )}
    </form>
  );
}
