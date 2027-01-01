import type * as defs from '@caselens/catalog';
import type { DisplayValue as DisplayValueData } from '@caselens/catalog';
import type { PolicyClause } from '@caselens/contracts';
import { useCallback, useId } from 'react';

import { useHost } from '../context';
import { formatDate, formatDateTime, formatMoney, formatNumber } from '../format';
import type { NodeProps, PropsOf } from '../registry';
import { safeHref } from '../safe-href';
import { AuthorLabel, authorLine } from './authorship';
import { Line, Shape } from './skeleton';
import { FOCUS_RING, TONE_BADGE, cx } from './styles';
import { unbroken } from './unbroken';
import { useAsync } from './use-async';

const HEADING_CLASS = {
  2: 'text-view-heading text-ink',
  3: 'text-passage-heading text-ink',
  4: 'text-body font-semibold text-ink',
} as const;

export function Heading({ props }: NodeProps<PropsOf<typeof defs.Heading>>) {
  const text = unbroken(props.text);
  if (props.level === 2) return <h2 className={HEADING_CLASS[2]}>{text}</h2>;
  if (props.level === 3) return <h3 className={HEADING_CLASS[3]}>{text}</h3>;
  return <h4 className={HEADING_CLASS[4]}>{text}</h4>;
}

/** The warning passage is the only one marked: yellow means a person must look here. */
const TEXT_TONE = {
  default: { className: 'text-ink', prefix: null },
  muted: { className: 'text-muted', prefix: null },
  success: { className: 'text-ok', prefix: 'Success:' },
  warning: {
    className: '-mx-1 bg-mark box-decoration-clone px-1 py-0.5 text-markink',
    prefix: 'Warning:',
  },
  danger: { className: 'text-bad', prefix: 'Important:' },
} as const;

export function Text({ props }: NodeProps<PropsOf<typeof defs.Text>>) {
  const tone = TEXT_TONE[props.tone];
  const text = (
    <>
      {tone.prefix !== null && <strong className="font-semibold">{tone.prefix} </strong>}
      {unbroken(props.text)}
    </>
  );
  const base = cx(
    'wrap-break-word whitespace-pre-line',
    props.size === 'sm' ? 'text-label' : 'text-body',
  );
  if (props.tone === 'warning') {
    return (
      <p className={base}>
        <mark className={tone.className}>{text}</mark>
      </p>
    );
  }
  return <p className={cx(base, tone.className)}>{text}</p>;
}

export function Badge({ props }: NodeProps<PropsOf<typeof defs.Badge>>) {
  return (
    <span
      className={cx(
        'inline-flex w-fit items-center rounded-full border px-2 py-0.5 text-label font-medium',
        TONE_BADGE[props.tone],
      )}
    >
      {unbroken(props.label)}
    </span>
  );
}

function DisplayValue({ value }: { readonly value: DisplayValueData }) {
  const { allowedLinkHosts } = useHost();
  switch (value.kind) {
    case 'text':
      return <span className="break-words">{unbroken(value.text)}</span>;
    case 'number':
      return <span>{formatNumber(value.value)}</span>;
    case 'money':
      return <span>{formatMoney(value)}</span>;
    case 'date':
      return <time dateTime={value.value}>{formatDate(value.value) ?? value.value}</time>;
    case 'datetime':
      return <time dateTime={value.value}>{formatDateTime(value.value) ?? value.value}</time>;
    case 'link': {
      const href = safeHref(value.href, allowedLinkHosts);
      if (href === null) {
        return (
          <span>
            {unbroken(value.text)} <span className="text-muted">(link removed)</span>
          </span>
        );
      }
      return (
        <a
          href={href}
          rel="noreferrer"
          className={cx('text-accent underline underline-offset-2', FOCUS_RING)}
        >
          {unbroken(value.text)}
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
        <h3 id={titleId} className="text-passage-heading text-ink">
          {unbroken(props.title)}
        </h3>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-body sm:grid-cols-[minmax(8rem,auto)_1fr] sm:items-baseline">
        {props.items.map((item, index) => (
          <div
            key={index}
            className="flex flex-wrap items-baseline justify-between gap-x-3 sm:contents"
          >
            <dt className="text-label text-muted">{unbroken(item.label)}</dt>
            <dd className="min-w-0 font-semibold wrap-break-word text-ink">
              <DisplayValue value={item.value} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** The heading right under the label shows the clause id, so the id names the group from there. */
function ClauseBody({ clause }: { readonly clause: PolicyClause }) {
  const labelId = useId();
  const keyId = useId();
  return (
    <div
      role="group"
      aria-labelledby={`${labelId} ${keyId}`}
      className={cx('flex flex-col gap-1', authorLine('policy'))}
    >
      <AuthorLabel id={labelId} author="policy" />
      <p className="text-passage-heading text-ink">
        <span id={keyId} className="font-mono text-label font-medium text-ink2">
          {clause.clauseKey}
        </span>{' '}
        {unbroken(clause.title)}
      </p>
      <blockquote className="text-body whitespace-pre-line text-ink">
        {unbroken(clause.text)}
      </blockquote>
    </div>
  );
}

/** The place of a clause. Nothing says "Policy" before the server has given its text. */
function ClauseSkeleton() {
  const labelId = useId();
  return (
    <div className={cx('flex flex-col gap-1', authorLine('policy', true))}>
      <AuthorLabel id={labelId} author="policy" withdrawn />
      <p className="sr-only">Loading policy clause…</p>
      <Shape className="text-passage-heading">
        <Line className="w-1/2" />
      </Shape>
      <Shape className="text-body">
        <Line />
        <Line className="w-11/12" />
        {/* A narrow view breaks the same text into more lines. */}
        <Line className="@min-[600px]/surface:hidden" />
        <Line className="w-10/12 @min-[440px]/surface:hidden" />
        <Line className="w-3/5" />
      </Shape>
    </div>
  );
}

function ReadingCaption({ note }: { readonly note: string }) {
  const labelId = useId();
  return (
    <figcaption
      role="group"
      aria-labelledby={labelId}
      className={cx('flex flex-col gap-1 text-body text-ink2', authorLine('reading'))}
    >
      <AuthorLabel id={labelId} author="reading" />
      <p>
        <span className="font-medium">How it applies: </span>
        {unbroken(note)}
      </p>
    </figcaption>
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
      className="flex flex-col gap-2 wrap-break-word"
    >
      {clause.status === 'loading' && <ClauseSkeleton />}
      {clause.status === 'error' && (
        <p className="text-body text-bad">The policy clause could not be loaded.</p>
      )}
      {clause.status === 'success' &&
        (clause.value === null ? (
          <p className="text-body text-ink">
            Policy clause not found <span className="font-mono text-label">({props.clauseId})</span>
            .
          </p>
        ) : (
          <ClauseBody clause={clause.value} />
        ))}
      {props.note !== undefined && <ReadingCaption note={props.note} />}
    </figure>
  );
}
