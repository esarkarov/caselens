import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Logo } from '@/shared/ui/logo';

import { PAGE_COLUMN } from '../constants/page-layout';
import { ActionLink } from './action-link';

const SECTION_LINK = `inline-flex min-h-10.5 items-center text-body font-medium text-ink underline-offset-4 hover:text-accent hover:underline ${FOCUS_RING}`;

export function HomeHeader() {
  return (
    <header className="border-b border-line">
      <div className={`${PAGE_COLUMN} flex items-center justify-between gap-6 py-3`}>
        <p className="flex items-center gap-2.5 text-queue-subject font-bold text-ink">
          <Logo margin="fill-accent" />
          CaseLens
        </p>
        <div className="flex items-center gap-7">
          <nav aria-label="On this page" className="flex gap-7 max-md:hidden">
            <a href="#how-it-works" className={SECTION_LINK}>
              How it works
            </a>
            <a href="#who-does-what" className={SECTION_LINK}>
              Who does what
            </a>
          </nav>
          <ActionLink href="/sign-in" look="outline">
            Sign in
          </ActionLink>
        </div>
      </div>
    </header>
  );
}
