'use client';

import { useId, useState, type SyntheticEvent } from 'react';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';

import type { AuditFilter } from '../models/audit-filter';
import { AUDIT_TYPES, typeWords } from '../utils/audit-words';

export type FormFilter = Pick<AuditFilter, 'type' | 'from' | 'to'>;

export interface AuditFiltersProps {
  /** What the address holds; give the form a new key when it changes. */
  readonly initial: FormFilter;
  readonly onApply: (filter: FormFilter) => void;
  readonly onClear: () => void;
}

const EMPTY = { type: '', from: '', to: '' };

/** The page shows every time in UTC, so a `datetime-local` value is read as UTC too. */
const toInstant = (utc: string): string | undefined =>
  utc === '' ? undefined : new Date(`${utc}Z`).toISOString();

const toField = (instant: string | undefined): string =>
  instant === undefined ? '' : new Date(instant).toISOString().slice(0, 16);

export function AuditFilters({ initial, onApply, onClear }: AuditFiltersProps) {
  const [fields, setFields] = useState({
    type: initial.type ?? '',
    from: toField(initial.from),
    to: toField(initial.to),
  });
  const types =
    initial.type === undefined || AUDIT_TYPES.includes(initial.type)
      ? AUDIT_TYPES
      : [...AUDIT_TYPES, initial.type];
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
      <div className="flex flex-wrap gap-4 text-body">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-type`} className={FIELD_LABEL}>
            What
          </label>
          <select
            id={`${id}-type`}
            className={`${FIELD} max-w-full`}
            value={fields.type}
            onChange={(event) => {
              change('type', event.target.value);
            }}
          >
            <option value="">Everything</option>
            {types.map((type) => (
              <option key={type} value={type}>
                {typeWords(type)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-from`} className={FIELD_LABEL}>
            From (UTC)
          </label>
          <input
            id={`${id}-from`}
            type="datetime-local"
            className={FIELD}
            value={fields.from}
            onChange={(event) => {
              change('from', event.target.value);
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-to`} className={FIELD_LABEL}>
            Before (UTC)
          </label>
          <input
            id={`${id}-to`}
            type="datetime-local"
            className={FIELD}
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
          variant="outline"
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
