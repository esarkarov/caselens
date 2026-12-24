import { useId, type ReactNode } from 'react';

import { cx } from './styles';

/**
 * Who wrote a passage, shown only where the component type proves it (ADR 0008, R-3): `record`
 * for rows the server resolved from a dataset, `policy` for clause text the server loaded, and
 * the agent's own words otherwise.
 */
export type Author = 'record' | 'policy' | 'reading' | 'proposed' | 'drafted';

const LABEL: Readonly<Record<Exclude<Author, 'policy'>, string>> = {
  record: 'Record',
  reading: "Agent's reading, not policy",
  proposed: 'Proposed by the agent',
  drafted: 'Drafted by the agent',
};

const LINE: Readonly<Record<Author, string>> = {
  record: 'border-l-3 border-solid pl-3',
  policy: 'border-l-[5px] border-double pl-3',
  reading: 'border-l-3 border-dotted pl-3',
  proposed: 'border-l-3 border-dotted pl-3',
  drafted: 'border-l-3 border-dotted pl-3',
};

export const authorLine = (author: Author, withdrawn = false): string =>
  cx(LINE[author], withdrawn ? 'border-transparent' : 'border-ink2');

export function AuthorLabel({
  id,
  author,
  clauseKey,
  withdrawn = false,
}: Readonly<{ id: string; author: Author; clauseKey?: string; withdrawn?: boolean }>) {
  return (
    <p
      id={id}
      data-author-label=""
      aria-hidden={withdrawn ? true : undefined}
      className={cx('text-label font-semibold text-ink2', withdrawn && 'invisible')}
    >
      {author === 'policy' ? (
        <>
          Policy <span className="font-mono">{clauseKey}</span>
        </>
      ) : (
        LABEL[author]
      )}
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
