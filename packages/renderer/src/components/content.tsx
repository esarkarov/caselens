import type * as defs from '@caselens/catalog';
import type { DisplayValue as DisplayValueData } from '@caselens/catalog';
import type { PolicyClause } from '@caselens/contracts';
import { useCallback, useId } from 'react';

import { useHost } from '../context';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '../format';
import type { NodeProps, PropsOf } from '../registry';
import { safeHref } from '../safe-href';
import { FOCUS_RING, TONE_BADGE, cx } from './styles';
import { useAsync } from './use-async';

const HEADING_CLASS = {
  2: 'text-xl font-semibold text-slate-900',
  3: 'text-lg font-semibold text-slate-900',
  4: 'text-base font-semibold text-slate-900',
} as const;

export function Heading({ props }: NodeProps<PropsOf<typeof defs.Heading>>) {
  if (props.level === 2) return <h2 className={HEADING_CLASS[2]}>{props.text}</h2>;
  if (props.level === 3) return <h3 className={HEADING_CLASS[3]}>{props.text}</h3>;
  return <h4 className={HEADING_CLASS[4]}>{props.text}</h4>;
}

const TEXT_TONE = {
  default: { className: 'text-slate-900', prefix: null },
  muted: { className: 'text-slate-600', prefix: null },
  success: { className: 'text-emerald-800', prefix: 'Success:' },
  warning: { className: 'text-amber-900', prefix: 'Warning:' },
  danger: { className: 'text-red-800', prefix: 'Important:' },
} as const;

export function Text({ props }: NodeProps<PropsOf<typeof defs.Text>>) {
  const tone = TEXT_TONE[props.tone];
  return (
    <p
      className={cx(
        'break-words whitespace-pre-line',
        props.size === 'sm' ? 'text-sm' : 'text-base',
        tone.className,
      )}
    >
      {tone.prefix !== null && <strong className="font-semibold">{tone.prefix} </strong>}
      {props.text}
    </p>
  );
}

export function Badge({ props }: NodeProps<PropsOf<typeof defs.Badge>>) {
  return (
    <span
      className={cx(
        'inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-xs font-medium',
        TONE_BADGE[props.tone],
      )}
    >
      {props.label}
    </span>
  );
}

function DisplayValue({ value }: { readonly value: DisplayValueData }) {
  const { allowedLinkHosts } = useHost();
  switch (value.kind) {
    case 'text':
      return <span className="break-words">{value.text}</span>;
    case 'number':
      return <span className="tabular-nums">{formatNumber(value.value)}</span>;
    case 'money':
      return <span className="tabular-nums">{formatMoney(value)}</span>;
    case 'date':
      return <time dateTime={value.value}>{formatDate(value.value) ?? value.value}</time>;
    case 'datetime':
      return <time dateTime={value.value}>{formatDateTime(value.value) ?? value.value}</time>;
    case 'link': {
      const href = safeHref(value.href, allowedLinkHosts);
      if (href === null) {
        return (
          <span>
            {value.text} <span className="text-slate-600">(link removed)</span>
          </span>
        );
      }
      return (
        <a
          href={href}
          rel="noreferrer"
          className={cx('text-sky-800 underline underline-offset-2', FOCUS_RING)}
        >
          {value.text}
        </a>
      );
    }
  }
}

export function KeyValueList({ props }: NodeProps<PropsOf<typeof defs.KeyValueList>>) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={props.title === undefined ? undefined : titleId}
      className="flex flex-col gap-2"
    >
      {props.title !== undefined && (
        <h3 id={titleId} className="text-base font-semibold text-slate-900">
          {props.title}
        </h3>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-[minmax(8rem,auto)_1fr]">
        {props.items.map((item, index) => (
          <div key={index} className="contents">
            <dt className="font-medium text-slate-700">{item.label}</dt>
            <dd className="text-slate-900">
              <DisplayValue value={item.value} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function ClauseBody({ clause }: { readonly clause: PolicyClause }) {
  return (
    <>
      <p className="text-sm font-semibold text-slate-900">
        <span className="font-mono text-xs text-slate-700">{clause.clauseKey}</span> {clause.title}
      </p>
      <blockquote className="border-l-2 border-slate-300 pl-3 text-sm whitespace-pre-line text-slate-800">
        {clause.text}
      </blockquote>
    </>
  );
}

export function PolicyCitation({ props }: NodeProps<PropsOf<typeof defs.PolicyCitation>>) {
  const { resolvePolicyClause } = useHost();
  const load = useCallback(
    () => resolvePolicyClause(props.clauseId),
    [resolvePolicyClause, props.clauseId],
  );
  const clause = useAsync(load);

  return (
    <figure
      aria-label="Policy citation"
      aria-busy={clause.status === 'loading'}
      className="flex flex-col gap-2 rounded-md border border-slate-200 bg-slate-50 p-3"
    >
      {clause.status === 'loading' && (
        <p className="text-sm text-slate-700">Loading policy clause…</p>
      )}
      {clause.status === 'error' && (
        <p className="text-sm text-red-800">The policy clause could not be loaded.</p>
      )}
      {clause.status === 'success' &&
        (clause.value === null ? (
          <p className="text-sm text-slate-800">
            Policy clause not found <span className="font-mono text-xs">({props.clauseId})</span>.
          </p>
        ) : (
          <ClauseBody clause={clause.value} />
        ))}
      {props.note !== undefined && (
        <figcaption className="text-sm text-slate-700">
          <span className="font-medium">How it applies: </span>
          {props.note}
        </figcaption>
      )}
    </figure>
  );
}
