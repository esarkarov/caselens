import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * The names of `globals.css`. Without them `tailwind-merge` reads `text-label` as a colour, and a
 * later `text-ink` would remove the size.
 */
const merge = extendTailwindMerge({
  extend: {
    theme: {
      color: [
        'ground',
        'sheet',
        'pane',
        'raise',
        'ink',
        'ink2',
        'muted',
        'line',
        'field',
        'nav',
        'nav2',
        'navink',
        'navmut',
        'accent',
        'accenth',
        'onacc',
        'focus',
        'mark',
        'markink',
        'markline',
        'bad',
        'ok',
      ],
      text: [
        'amount',
        'action',
        'page-title',
        'case-title',
        'view-heading',
        'queue-subject',
        'lead',
        'passage-heading',
        'body',
        'side-pane',
        'label',
        'detail',
      ],
      radius: ['control', 'dialog'],
      shadow: ['dialog', 'drawer'],
    },
  },
});

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}
