import type { Tone } from '@caselens/catalog';

export const cx = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter((value): value is string => typeof value === 'string' && value !== '').join(' ');

export const FOCUS_RING =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700';

export const BUTTON = {
  primary: cx(
    'inline-flex items-center justify-center rounded-md bg-sky-800 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-900 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700',
    FOCUS_RING,
  ),
  secondary: cx(
    'inline-flex items-center justify-center rounded-md border border-slate-400 bg-white px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-500',
    FOCUS_RING,
  ),
} as const;

export const INPUT = cx(
  'rounded-md border border-slate-400 bg-white px-2 py-1.5 text-sm text-slate-900 aria-invalid:border-red-700',
  FOCUS_RING,
);

export const TONE_BADGE: Readonly<Record<Tone, string>> = {
  neutral: 'border-slate-300 bg-slate-100 text-slate-800',
  info: 'border-sky-300 bg-sky-50 text-sky-900',
  success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  warning: 'border-amber-400 bg-amber-50 text-amber-900',
  danger: 'border-red-300 bg-red-50 text-red-900',
};

export const TONE_BORDER: Readonly<Record<Tone, string>> = {
  neutral: 'border-l-slate-300',
  info: 'border-l-sky-600',
  success: 'border-l-emerald-600',
  warning: 'border-l-amber-500',
  danger: 'border-l-red-600',
};

export const TONE_LABEL: Readonly<Record<Tone, string | null>> = {
  neutral: null,
  info: 'Info',
  success: 'Success',
  warning: 'Warning',
  danger: 'Alert',
};
