'use client';

import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';

const BASE =
  'rounded-md px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800 disabled:cursor-not-allowed';

const VARIANTS = {
  primary: 'bg-teal-800 text-white hover:bg-teal-900 disabled:bg-slate-500',
  secondary: 'border border-slate-400 text-slate-900 hover:bg-slate-50 disabled:text-slate-500',
} as const;

export interface ButtonProps extends ComponentProps<'button'> {
  readonly variant?: keyof typeof VARIANTS;
  /** Styles the single child, such as a link, instead of rendering a button. */
  readonly asChild?: boolean;
}

export function Button({
  variant = 'primary',
  asChild = false,
  className,
  type = 'button',
  ...props
}: ButtonProps) {
  const classes = [BASE, VARIANTS[variant], className].filter(Boolean).join(' ');
  if (asChild) return <Slot.Root className={classes} {...props} />;
  return <button type={type} className={classes} {...props} />;
}
