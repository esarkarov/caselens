import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { PAGE_COLUMN } from '../constants/page-layout';
import { ActionLink } from './action-link';
import { CaseExcerpt } from './case-excerpt';

/**
 * A size for this heading only, approved by the owner: the type scale has no step for it. It is
 * smaller where the column is narrow, so that it takes four lines at most, and always larger than a
 * section title.
 */
const HEADLINE =
  'text-[42px] leading-[1.1] font-[750] tracking-[-0.035em] text-balance lg:max-[1160px]:text-[36px] max-[600px]:text-[34px] max-[375px]:text-[30px]';

export function Hero() {
  return (
    <div
      className={`${PAGE_COLUMN} grid gap-x-14 gap-y-12 pt-16 pb-20 max-lg:pt-10 max-lg:pb-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]`}
    >
      <div className="flex flex-col items-start gap-5">
        <p className="text-label font-semibold text-accent">Case resolution for support teams</p>
        <h1 className={HEADLINE}>
          <span className="block">An agent investigates the case.</span>{' '}
          <span className="block">A person decides it.</span>
        </h1>
        <p className="max-w-[34rem] text-lead text-ink2">
          Late deliveries and damaged items take time: someone has to read the order, the shipment
          scans, the history and the policy. In CaseLens, an AI agent does the reading and shows the
          evidence beside the action it proposes.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-3">
          <ActionLink href="/cases" look="primary">
            Open the case list
          </ActionLink>
          <a
            href="#how-it-works"
            className={`inline-flex min-h-10.5 items-center text-body font-semibold text-accent underline underline-offset-4 hover:text-accenth max-lg:min-h-11.5 ${FOCUS_RING}`}
          >
            See how it works
          </a>
        </div>
      </div>
      <CaseExcerpt />
    </div>
  );
}
