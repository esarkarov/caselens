import Link from 'next/link';

import { FOCUS_RING } from '@/shared/ui/focus-ring';

import { PAGE_COLUMN } from '../constants/page-layout';

const FOOTER_LINK = `inline-flex min-h-8.5 items-center text-accent underline underline-offset-4 hover:text-accenth ${FOCUS_RING}`;

export function HomeFooter() {
  return (
    <footer className="border-t border-line">
      <div
        className={`${PAGE_COLUMN} flex flex-wrap items-center justify-between gap-x-10 gap-y-2 py-6 text-label text-ink2`}
      >
        <p>CaseLens, a case workspace for support teams.</p>
        <ul className="flex flex-wrap gap-x-6">
          <li>
            <a href="#how-it-works" className={FOOTER_LINK}>
              How it works
            </a>
          </li>
          <li>
            <a href="#who-does-what" className={FOOTER_LINK}>
              Who does what
            </a>
          </li>
          <li>
            <Link href="/sign-in" className={FOOTER_LINK}>
              Sign in
            </Link>
          </li>
        </ul>
      </div>
    </footer>
  );
}
