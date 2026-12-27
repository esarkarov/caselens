import { useId, type ReactNode } from 'react';

import { cx } from './styles';

/**
 * Who wrote a passage, shown only where the component type proves it (ADR 0008, R-3): `record`
 * for rows the server resolved from a dataset, `policy` for clause text the server loaded,
 * `caselens` for what the server worked out from the record, and the agent's own words otherwise.
 */
export type Author =
  'record' | 'policy' | 'caselens' | 'question' | 'reading' | 'proposed' | 'drafted';

const LABEL: Readonly<Record<Author, string>> = {
  record: 'Record',
  policy: 'Policy',
  caselens: 'CaseLens',
  question: "The agent's question",
  reading: "Agent's reading, not policy",
  proposed: 'Proposed by the agent',
  drafted: 'Drafted by the agent',
};

/** In the margin, line and space together are as wide as the inset of a passage without a label. */
const THIN = 'border-l-3 pl-3 @min-[600px]/surface:in-data-margin:pl-[17px]';
const THICK = 'border-l-[5px] pl-3 @min-[600px]/surface:in-data-margin:pl-[15px]';

const LINE: Readonly<Record<Author, string>> = {
  record: `${THIN} border-solid`,
  policy: `${THICK} border-double`,
  caselens: `${THIN} border-dashed`,
  question: `${THIN} border-dotted`,
  reading: `${THIN} border-dotted`,
  proposed: `${THIN} border-dotted`,
  drafted: `${THIN} border-dotted`,
};

/**
 * With room for the margin (R-3), the label leaves the column for a zero-wide one of its own and
 * hangs to the left of the line, so its height still counts and the DOM order stays.
 */
const MARGIN_GRID =
  '@min-[600px]/surface:in-data-margin:-ml-5 @min-[600px]/surface:in-data-margin:grid @min-[600px]/surface:in-data-margin:grid-cols-[0_minmax(0,1fr)] @min-[600px]/surface:in-data-margin:gap-x-0 @min-[600px]/surface:in-data-margin:content-start @min-[600px]/surface:in-data-margin:*:not-first:col-start-2';
const MARGIN_LABEL =
  '@min-[600px]/surface:in-data-margin:row-span-2 @min-[600px]/surface:in-data-margin:-ml-31 @min-[600px]/surface:in-data-margin:w-26 @min-[600px]/surface:in-data-margin:pr-3 @min-[600px]/surface:in-data-margin:text-right';

export const authorLine = (author: Author, withdrawn = false): string =>
  cx(MARGIN_GRID, LINE[author], withdrawn ? 'border-transparent' : 'border-ink2');

export function AuthorLabel({
  id,
  author,
  withdrawn = false,
}: Readonly<{ id: string; author: Author; withdrawn?: boolean }>) {
  return (
    <p
      id={id}
      data-author-label=""
      aria-hidden={withdrawn ? true : undefined}
      className={cx('text-label font-semibold text-ink2', MARGIN_LABEL, withdrawn && 'invisible')}
    >
      {LABEL[author]}
    </p>
  );
}

/**
 * A labelled passage: the label is the group's first child and names it. A `withdrawn` label
 * keeps its place but is neither shown nor announced, so nothing moves under a person typing.
 */
export function Authored({
  author,
  withdrawn = false,
  className,
  children,
}: Readonly<{
  author: Exclude<Author, 'policy'>;
  withdrawn?: boolean;
  className?: string;
  children: ReactNode;
}>) {
  const labelId = useId();
  return (
    <div
      role={withdrawn ? undefined : 'group'}
      aria-labelledby={withdrawn ? undefined : labelId}
      className={cx('flex flex-col', authorLine(author, withdrawn), className)}
    >
      <AuthorLabel id={labelId} author={author} withdrawn={withdrawn} />
      {children}
    </div>
  );
}
