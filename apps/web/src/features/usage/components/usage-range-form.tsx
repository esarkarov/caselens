'use client';

import type { UsageQuery } from '@caselens/contracts';
import { useId } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { FieldProblem } from '@/shared/ui/field-problem';
import { schemaResolver } from '@/shared/utils/schema-resolver';

import { UsageRange, type DayRange } from '../schemas/day-range';

export interface UsageRangeFormProps {
  readonly initial: DayRange;
  readonly onApply: (query: UsageQuery) => void;
}

export function UsageRangeForm({ initial, onApply }: UsageRangeFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<DayRange, unknown, UsageQuery>({
    defaultValues: initial,
    resolver: schemaResolver(UsageRange),
    // A problem stays until the next "Show usage".
    reValidateMode: 'onSubmit',
  });
  const id = useId();
  const problem = (errors.from ?? errors.through)?.message;
  const describedBy = problem === undefined ? undefined : `${id}-problem`;

  return (
    <form
      aria-label="Choose the days"
      noValidate
      onSubmit={(event) => {
        void handleSubmit(onApply)(event);
      }}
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
          aria-invalid={errors.from !== undefined || undefined}
          aria-describedby={describedBy}
          {...register('from')}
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
          aria-invalid={errors.through !== undefined || undefined}
          aria-describedby={describedBy}
          {...register('through')}
        />
      </div>
      <Button type="submit">Show usage</Button>
      {problem === undefined ? null : (
        <div className="basis-full">
          <FieldProblem id={`${id}-problem`}>{problem}</FieldProblem>
        </div>
      )}
    </form>
  );
}
