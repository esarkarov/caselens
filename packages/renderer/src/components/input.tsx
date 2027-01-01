import type * as defs from '@caselens/catalog';
import type { JsonValue } from '@caselens/contracts';
import { useId, useState, type SubmitEvent } from 'react';

import { useStateValue, useStore } from '../context';
import type { NodeProps, PropsOf } from '../registry';
import { BOX, BUTTON, FOCUS_RING, INPUT, cx } from './styles';
import { unbroken } from './unbroken';
import { LOCKED, useSent } from './use-sent';

type FormProps = PropsOf<typeof defs.Form>;
type FormField = FormProps['fields'][number];
type FilterField = PropsOf<typeof defs.FilterBar>['filters'][number];
type Values = Readonly<Record<string, string | boolean>>;

const storedField = (stored: JsonValue | undefined, name: string): JsonValue | undefined =>
  typeof stored === 'object' &&
  stored !== null &&
  !Array.isArray(stored) &&
  Object.hasOwn(stored, name)
    ? stored[name]
    : undefined;

function initialValues(
  fields: readonly (FormField | FilterField)[],
  stored: JsonValue | undefined,
): Values {
  return Object.fromEntries(
    fields.map((item): [string, string | boolean] => {
      const value = storedField(stored, item.name);
      if (item.kind === 'checkbox') return [item.name, value === true];
      if (typeof value === 'number') return [item.name, String(value)];
      return [item.name, typeof value === 'string' ? value : ''];
    }),
  );
}

function toJson(fields: readonly (FormField | FilterField)[], values: Values): JsonValue {
  return Object.fromEntries(
    fields.map((item): [string, JsonValue] => {
      const value = values[item.name];
      if (typeof value === 'boolean') return [item.name, value];
      const text = (value ?? '').trim();
      if (text === '') return [item.name, null];
      return [item.name, item.kind === 'number' ? Number(text) : text];
    }),
  );
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function fieldError(item: FormField, value: string | boolean | undefined): string | null {
  if (item.kind === 'checkbox') {
    return item.required && value !== true ? 'This box must be checked.' : null;
  }
  const text = typeof value === 'string' ? value.trim() : '';
  if (text === '') return item.required ? 'This field is required.' : null;
  switch (item.kind) {
    case 'email':
      return EMAIL.test(text) ? null : 'Enter an email address.';
    case 'date':
      return DATE.test(text) ? null : 'Enter a date.';
    case 'select':
      return item.options.some((option) => option.value === text) ? null : 'Choose an option.';
    case 'number': {
      const number = Number(text);
      if (!Number.isFinite(number)) return 'Enter a number.';
      if (item.integer && !Number.isInteger(number)) return 'Enter a whole number.';
      if (item.min !== undefined && number < item.min) return `Enter ${String(item.min)} or more.`;
      if (item.max !== undefined && number > item.max) return `Enter ${String(item.max)} or less.`;
      return null;
    }
    case 'text':
    case 'textarea':
      return text.length > item.maxLength
        ? `Use ${String(item.maxLength)} characters or fewer.`
        : null;
  }
}

interface ControlProps {
  readonly item: FormField;
  readonly id: string;
  readonly value: string | boolean | undefined;
  readonly describedBy: string | undefined;
  readonly invalid: boolean;
  readonly onChange: (value: string | boolean) => void;
}

function Control({ item, id, value, describedBy, invalid, onChange }: ControlProps) {
  const common = {
    id,
    name: item.name,
    required: item.required,
    'aria-invalid': invalid || undefined,
    'aria-describedby': describedBy,
  };
  const text = typeof value === 'string' ? value : '';
  switch (item.kind) {
    case 'checkbox':
      return (
        <input
          {...common}
          type="checkbox"
          checked={value === true}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          className={cx('size-4 accent-accent', FOCUS_RING)}
        />
      );
    case 'textarea':
      return (
        <textarea
          {...common}
          rows={4}
          maxLength={item.maxLength}
          value={text}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={INPUT}
        />
      );
    case 'select':
      return (
        <select
          {...common}
          value={text}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={INPUT}
        >
          <option value="">Choose…</option>
          {item.options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    case 'number':
      return (
        <input
          {...common}
          type="number"
          inputMode={item.integer ? 'numeric' : 'decimal'}
          step={item.integer ? 1 : 'any'}
          min={item.min}
          max={item.max}
          value={text}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={INPUT}
        />
      );
    case 'text':
    case 'email':
    case 'date':
      return (
        <input
          {...common}
          type={item.kind}
          maxLength={item.kind === 'text' ? item.maxLength : undefined}
          value={text}
          onChange={(event) => {
            onChange(event.target.value);
          }}
          className={INPUT}
        />
      );
  }
}

interface SubmitButtonProps {
  readonly label: string;
  readonly locked: boolean;
  /** The element that says why, once it is locked. */
  readonly lockedId: string;
}

const SubmitButton = ({ label, locked, lockedId }: SubmitButtonProps) => (
  <button
    type="submit"
    className={BUTTON.primary}
    aria-disabled={locked ? true : undefined}
    aria-describedby={locked ? lockedId : undefined}
  >
    {label}
  </button>
);

export function Form({ props, emit }: NodeProps<FormProps>) {
  const store = useStore();
  const stored = useStateValue(props.statePath);
  const baseId = useId();
  const [draft, setDraft] = useState<Values | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitted, setSubmitted] = useSent<true>();
  /** What the form was shown with, kept because Submit puts its values into the state. */
  const [shownWith, setShownWith] = useState<{
    readonly submitted: string;
    readonly values: string;
  } | null>(null);
  const values = draft ?? initialValues(props.fields, stored);
  const jsonOf = (of: Values) => JSON.stringify(toJson(props.fields, of));
  const current = jsonOf(values);
  const inState = jsonOf(initialValues(props.fields, stored));
  const first = shownWith?.submitted === inState ? shownWith.values : inState;
  const fieldId = (name: string) => `${baseId}-${name}`;
  const lockedId = useId();

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitted) return;
    const found = Object.fromEntries(
      props.fields.flatMap((item) => {
        const error = fieldError(item, values[item.name]);
        return error === null ? [] : [[item.name, error]];
      }),
    );
    setErrors(found);
    const firstInvalid = props.fields.find((item) => Object.hasOwn(found, item.name));
    if (firstInvalid !== undefined) {
      document.getElementById(fieldId(firstInvalid.name))?.focus();
      setSubmitted(null);
      return;
    }
    const payload = toJson(props.fields, values);
    store.setState(props.statePath, payload);
    setShownWith({ submitted: current, values: first });
    setDraft(null);
    setSubmitted(true);
    emit('submit', payload);
  };

  const errorCount = Object.keys(errors).length;
  return (
    <form
      noValidate
      aria-labelledby={`${baseId}-title`}
      data-unsent-form={current === first ? undefined : current}
      onSubmit={submit}
      className={cx('flex flex-col gap-4', BOX)}
    >
      <h3 id={`${baseId}-title`} className="text-passage-heading text-ink">
        {unbroken(props.title)}
      </h3>
      {props.description !== undefined && (
        <p className="text-body text-ink2">{unbroken(props.description)}</p>
      )}
      <p role="alert" className="text-body font-medium text-bad">
        {errorCount > 0
          ? `Check ${String(errorCount)} ${errorCount === 1 ? 'field' : 'fields'} below.`
          : ''}
      </p>
      {props.fields.map((item) => {
        const id = fieldId(item.name);
        const error = errors[item.name];
        const describedBy =
          [
            item.help === undefined ? null : `${id}-help`,
            error === undefined ? null : `${id}-error`,
          ]
            .filter((value) => value !== null)
            .join(' ') || undefined;
        const label = (
          <label htmlFor={id} className="text-label font-semibold text-ink">
            {unbroken(item.label)}
            {item.required && <span className="font-normal text-ink2"> (required)</span>}
          </label>
        );
        const control = (
          <Control
            item={item}
            id={id}
            value={values[item.name]}
            describedBy={describedBy}
            invalid={error !== undefined}
            onChange={(value) => {
              setDraft({ ...values, [item.name]: value });
            }}
          />
        );
        return (
          <div key={item.name} className="flex flex-col gap-1">
            {item.kind === 'checkbox' ? (
              <div className="flex items-center gap-2">
                {control}
                {label}
              </div>
            ) : (
              <>
                {label}
                {control}
              </>
            )}
            {item.help !== undefined && (
              <p id={`${id}-help`} className="text-detail text-muted">
                {unbroken(item.help)}
              </p>
            )}
            {error !== undefined && (
              <p id={`${id}-error`} className="text-body text-bad">
                {error}
              </p>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        <SubmitButton label={props.submitLabel} locked={submitted === true} lockedId={lockedId} />
        <p id={lockedId} role="status" className="text-body text-ink2">
          {submitted && LOCKED}
        </p>
      </div>
    </form>
  );
}

export function FilterBar({ props, emit }: NodeProps<PropsOf<typeof defs.FilterBar>>) {
  const store = useStore();
  const stored = useStateValue(props.statePath);
  const baseId = useId();
  const [draft, setDraft] = useState<Values | null>(null);
  const [applied, setApplied] = useSent<true>();
  const lockedId = useId();
  const values = draft ?? initialValues(props.filters, stored);

  const apply = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (applied) return;
    const payload = toJson(props.filters, values);
    store.setState(props.statePath, payload);
    setDraft(null);
    setApplied(true);
    emit('apply', payload);
  };

  return (
    <form
      role="search"
      aria-label={props.label}
      onSubmit={apply}
      className="flex flex-wrap items-end gap-3 border border-line bg-pane p-3"
    >
      {props.filters.map((item) => {
        const id = `${baseId}-${item.name}`;
        const value = values[item.name];
        const text = typeof value === 'string' ? value : '';
        const onChange = (next: string) => {
          setDraft({ ...values, [item.name]: next });
        };
        return (
          <div key={item.name} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-label font-semibold text-ink">
              {unbroken(item.label)}
            </label>
            {item.kind === 'select' ? (
              <select
                id={id}
                value={text}
                onChange={(event) => {
                  onChange(event.target.value);
                }}
                className={INPUT}
              >
                <option value="">Any</option>
                {item.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={id}
                type={item.kind}
                maxLength={item.kind === 'text' ? 200 : undefined}
                value={text}
                onChange={(event) => {
                  onChange(event.target.value);
                }}
                className={INPUT}
              />
            )}
          </div>
        );
      })}
      <SubmitButton label={props.applyLabel} locked={applied === true} lockedId={lockedId} />
      <p id={lockedId} role="status" className="w-full text-body text-ink2 empty:-mt-3">
        {applied && LOCKED}
      </p>
    </form>
  );
}
