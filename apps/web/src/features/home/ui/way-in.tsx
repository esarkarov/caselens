import { PAGE_COLUMN, SECTION_TITLE } from '../constants/page-layout';
import { ActionLink } from './action-link';

/** Looks like the decision panel of the app: here it is the reader's turn. */
export function WayIn() {
  return (
    <section aria-labelledby="way-in-title" className={`${PAGE_COLUMN} pb-20 max-lg:pb-14`}>
      <div className="flex flex-wrap items-center justify-between gap-x-12 gap-y-6 border-l-5 border-accent bg-pane px-8 py-9 max-lg:px-5 max-lg:py-7">
        <div className="max-w-[62ch]">
          <h2 id="way-in-title" className={SECTION_TITLE}>
            Start with a case
          </h2>
          <p className="mt-2 text-lead text-ink2">
            Sign in, pick a case and ask the agent about it. You see the cases your role may open.
          </p>
        </div>
        <ActionLink href="/cases" look="primary">
          Open the case list
        </ActionLink>
      </div>
    </section>
  );
}
