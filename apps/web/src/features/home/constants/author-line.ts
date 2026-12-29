/**
 * Design system section 6: the line in the margin of a case view, by who is speaking. Line and
 * space together are 20 px, so the text behind a thin and a thick line starts at the same place.
 */
export const AUTHOR_LINE = {
  agent: 'border-l-3 border-dotted border-ink2 pl-[17px]',
  record: 'border-l-3 border-solid border-ink2 pl-[17px]',
  policy: 'border-l-5 border-double border-ink2 pl-[15px]',
  person: 'border-l-5 border-solid border-accent pl-[15px]',
} as const;

export type Author = keyof typeof AUTHOR_LINE;
