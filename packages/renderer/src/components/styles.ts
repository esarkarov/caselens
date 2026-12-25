import type { Tone } from '@caselens/catalog';

/**
 * Every class here is a design token name the host defines (README, "Styling contract"); the
 * renderer imports nothing from the web app.
 */
export const cx = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter((value): value is string => typeof value === 'string' && value !== '').join(' ');

export const FOCUS_RING =
  'focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus';

const BUTTON_BASE = cx(
  'inline-flex min-h-10.5 items-center justify-center gap-2 rounded-control border-[1.5px] px-5 text-body font-semibold whitespace-nowrap max-lg:min-h-11.5',
  'disabled:cursor-not-allowed disabled:border-line disabled:bg-ground disabled:text-muted',
  'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-ground aria-disabled:text-muted',
  'motion-safe:transition-colors motion-safe:duration-120',
  FOCUS_RING,
);

/** The product's primary and outline buttons (design system sections 7 and 8), repeated here. */
export const BUTTON = {
  primary: cx(
    BUTTON_BASE,
    'border-accent bg-accent text-onacc hover:border-accenth hover:bg-accenth disabled:hover:border-line disabled:hover:bg-ground aria-disabled:hover:border-line aria-disabled:hover:bg-ground',
  ),
  outline: cx(
    BUTTON_BASE,
    'border-field bg-raise text-ink hover:border-ink disabled:hover:border-line aria-disabled:hover:border-line',
  ),
} as const;

/**
 * A passage in a box of its own. With a margin, its border and padding hang in it, so the text
 * starts where that of every other passage does.
 */
export const BOX = 'border border-line bg-sheet p-4 @min-[600px]/surface:in-data-margin:-ml-[17px]';

/** Leads to a warning, so it is one of the few places that may use the marker. */
export const MARKED_LINK = cx(
  'bg-mark box-decoration-clone px-1 py-0.5 font-semibold text-markink underline underline-offset-2',
  FOCUS_RING,
);

export const INPUT = cx(
  'rounded-control border-[1.5px] border-field bg-sheet px-3 py-2 text-body text-ink aria-invalid:border-bad',
  FOCUS_RING,
);

/**
 * Yellow means a person must look, so no tone here uses `mark`: `warning` is a word the model chose
 * for a status and gets the `markline` border with normal ink. `info` and `neutral` are ink on
 * pane.
 */
export const TONE_BADGE: Readonly<Record<Tone, string>> = {
  neutral: 'border-line bg-pane text-ink',
  info: 'border-field bg-pane text-ink',
  success: 'border-ok bg-sheet text-ok',
  warning: 'border-markline bg-sheet text-ink',
  danger: 'border-bad bg-sheet text-bad',
};

export const TONE_BORDER: Readonly<Record<Tone, string>> = {
  neutral: 'border-l-field',
  info: 'border-l-ink2',
  success: 'border-l-ok',
  warning: 'border-l-markline',
  danger: 'border-l-bad',
};

export const TONE_LABEL: Readonly<Record<Tone, string | null>> = {
  neutral: null,
  info: 'Info',
  success: 'Success',
  warning: 'Warning',
  danger: 'Alert',
};
