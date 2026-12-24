'use client';

import { useId, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';

import { AUDIT_TYPES, typeWords } from '../audit-words';
import type { AuditFilter } from '../queries';

export type FormFilter = Pick<AuditFilter, 'type' | 'from' | 'to'>;

export interface AuditFiltersProps {
  readonly onApply: (filter: FormFilter) => void;
  readonly onClear: () => void;
}

const INPUT =
  'rounded-md border border-slate-400 px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800';

const EMPTY = { type: '', from: '', to: '' };

/** The page shows every time in UTC, so a `datetime-local` value is read as UTC too. */
const toInstant = (utc: string): string | undefined =>
  utc === '' ? undefined : new Date(`${utc}Z`).toISOString();

export function AuditFilters({ onApply, onClear }: AuditFiltersProps) {
  const [fields, setFields] = useState(EMPTY);
  const id = useId();
  const change = (name: keyof typeof EMPTY, value: string) => {
    setFields((current) => ({ ...current, [name]: value }));
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const from = toInstant(fields.from);
    const to = toInstant(fields.to);
    onApply({
      ...(fields.type === '' ? {} : { type: fields.type }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
    });
  };

  return (
    <form aria-label="Filter the audit log" onSubmit={submit} className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-4 text-sm">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-type`} className="font-medium">
            What
          </label>
          <select
            id={`${id}-type`}
            className={INPUT}
            value={fields.type}
            onChange={(event) => {
              change('type', event.target.value);
            }}
          >
            <option value="">Everything</option>
            {AUDIT_TYPES.map((type) => (
              <option key={type} value={type}>
                {typeWords(type)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-from`} className="font-medium">
            From (UTC)
          </label>
          <input
            id={`${id}-from`}
            type="datetime-local"
            className={INPUT}
            value={fields.from}
            onChange={(event) => {
              change('from', event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-to`} className="font-medium">
            Before (UTC)
          </label>
          <input
            id={`${id}-to`}
            type="datetime-local"
            className={INPUT}
            value={fields.to}
            onChange={(event) => {
              change('to', event.target.value);
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">Apply filters</Button>
        <Button
          variant="secondary"
          onClick={() => {
            setFields(EMPTY);
            onClear();
          }}
        >
          Clear filters
        </Button>
      </div>
    </form>
  );
}
