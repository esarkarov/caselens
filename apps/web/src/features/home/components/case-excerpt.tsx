import type { ReactNode } from 'react';

import { AUTHOR_LINE, type Author } from '../constants/author-line';

interface PassageProps {
  readonly author: Author;
  readonly label: string;
  readonly children: ReactNode;
}

/** A passage as in a case view: who is speaking stands in the margin, or above on a narrow page. */
function Passage({ author, label, children }: PassageProps) {
  return (
    <div className="grid gap-y-1 @min-[520px]/excerpt:grid-cols-[104px_minmax(0,1fr)]">
      <p className="text-label font-semibold text-ink2 @min-[520px]/excerpt:pr-3.5 @min-[520px]/excerpt:text-right">
        {label}
      </p>
      <div className={`min-w-0 ${AUTHOR_LINE[author]}`}>{children}</div>
    </div>
  );
}

const FACTS = [
  ['Delivered', '2 Mar 2026'],
  ['Reported', '4 Mar 2026'],
  ['Price of the lid', '12.00 USD'],
] as const;

/**
 * Invented data in plain text: nothing here can be used, so nothing looks as if it could. The
 * caption and the sheet stand level with the label and the headline beside them.
 */
export function CaseExcerpt() {
  return (
    <figure className="flex flex-col gap-5">
      <figcaption className="text-label text-muted">
        <span className="font-semibold text-ink">Example with invented data:</span> part of a case
        view.
      </figcaption>
      <div className="border border-field bg-sheet">
        <p className="border-b border-line px-6 py-4 text-view-heading text-balance text-ink max-sm:px-4">
          Teapot arrived without its lid
        </p>
        <div className="px-6 py-6 max-sm:px-4 max-sm:py-5">
          <div className="@container/excerpt flex flex-col gap-6 max-sm:gap-5">
            <Passage author="record" label="Record">
              <dl className="flex flex-wrap gap-x-8.5 gap-y-2">
                {FACTS.map(([name, value]) => (
                  <div key={name}>
                    <dt className="text-label text-muted">{name}</dt>
                    <dd className="text-passage-heading text-ink">{value}</dd>
                  </div>
                ))}
              </dl>
            </Passage>
            <Passage author="policy" label="Policy">
              <p className="text-passage-heading text-ink">Missing parts</p>
              <p>
                If a part is missing and the customer reports it within 14 days, they may receive
                the price of the part.
              </p>
            </Passage>
            <Passage author="agent" label="Agent’s reading, not policy">
              <p className="text-ink2">
                Reported two days after delivery, so within the 14 days. The policy covers the lid.
              </p>
            </Passage>
            <Passage author="agent" label="Proposed by the agent">
              <p className="text-case-title text-ink">Refund 12.00 USD</p>
              <p className="text-label text-ink2">Effect, written by the server</p>
            </Passage>
            <Passage author="person" label="Your decision">
              <p className="py-1 leading-7">
                <mark className="bg-mark box-decoration-clone px-1 py-0.5 font-semibold text-markink">
                  Not decided yet. Nothing has run.
                </mark>
              </p>
            </Passage>
          </div>
        </div>
      </div>
    </figure>
  );
}
