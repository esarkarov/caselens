'use client';

import { useId } from 'react';
import { useForm } from 'react-hook-form';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { FieldProblem } from '@/shared/ui/field-problem';
import { schemaResolver } from '@/shared/utils/schema-resolver';

import { FilterFields, type FilterValues, type FormFilter } from '../schemas/filter-fields';
import { AUDIT_TYPES, typeWords } from '../utils/audit-words';

export interface AuditFiltersProps {
  /** What the address holds; give the form a new key when it changes. */
  readonly initial: FormFilter;
  readonly onApply: (filter: FormFilter) => void;
  readonly onClear: () => void;
}

const EMPTY: FilterValues = { type: '', from: '', to: '' };
/** The last minute that an address and the API can hold. */
const LATEST = '9999-12-31T23:59';

const toField = (instant: string | undefined): string =>
  instant === undefined ? '' : new Date(instant).toISOString().slice(0, 16);

export function AuditFilters({ initial, onApply, onClear }: AuditFiltersProps) {
  const starting: FilterValues = {
    type: initial.type ?? '',
    from: toField(initial.from),
    to: toField(initial.to),
  };
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<FilterValues, unknown, FormFilter>({
    defaultValues: starting,
    resolver: schemaResolver(FilterFields),
    reValidateMode: 'onSubmit',
  });
  const types =
    initial.type === undefined || AUDIT_TYPES.includes(initial.type)
      ? AUDIT_TYPES
      : [...AUDIT_TYPES, initial.type];
  const id = useId();
  const problem = (errors.from ?? errors.to)?.message;
  const wrong = { 'aria-invalid': true, 'aria-describedby': `${id}-problem` };

  return (
    <form
      aria-label="Filter the audit log"
      onSubmit={(event) => {
        void handleSubmit(onApply)(event);
      }}
      className="flex flex-wrap items-end gap-x-4 gap-y-3"
    >
      <div className="flex max-w-full min-w-0 flex-wrap gap-4 text-body">
        <div className="flex max-w-full flex-col gap-1">
          <label htmlFor={`${id}-type`} className={FIELD_LABEL}>
            What
          </label>
          <select
            id={`${id}-type`}
            className={FIELD}
            defaultValue={starting.type}
            {...register('type')}
          >
            <option value="">Everything</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {typeWords(type)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex max-w-full flex-col gap-1">
          <label htmlFor={`${id}-from`} className={FIELD_LABEL}>
            From (UTC)
          </label>
          <input
            id={`${id}-from`}
            type="datetime-local"
            className={FIELD}
            max={LATEST}
            defaultValue={starting.from}
            {...(errors.from && wrong)}
            {...register('from')}
          />
        </div>
        <div className="flex max-w-full flex-col gap-1">
          <label htmlFor={`${id}-to`} className={FIELD_LABEL}>
            Before (UTC)
          </label>
          <input
            id={`${id}-to`}
            type="datetime-local"
            className={FIELD}
            max={LATEST}
            defaultValue={starting.to}
            {...(errors.to && wrong)}
            {...register('to')}
          />
        </div>
      </div>
      {problem === undefined ? null : (
        <div className="basis-full text-body lg:order-last">
          <FieldProblem id={`${id}-problem`}>{problem}</FieldProblem>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Apply filters</Button>
        <Button
          variant="outline"
          onClick={() => {
            reset(EMPTY);
            onClear();
          }}
        >
          Clear filters
        </Button>
      </div>
    </form>
  );
}
