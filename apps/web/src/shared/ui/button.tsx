'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { useId, type ComponentProps, type MouseEvent } from 'react';

import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';

/** Design system sections 7 and 8; the renderer repeats these looks in its own `styles.ts`. */
const buttonStyles = cva(
  [
    'inline-flex items-center justify-center gap-2 rounded-control border-[1.5px] font-semibold whitespace-nowrap',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-ground disabled:text-muted',
    'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-ground aria-disabled:text-muted',
    'motion-safe:transition-colors motion-safe:duration-120',
    FOCUS_RING,
  ],
  {
    variants: {
      variant: {
        primary: 'border-accent bg-accent text-onacc hover:border-accenth hover:bg-accenth',
        outline: 'border-field bg-raise text-ink hover:border-ink',
        quiet:
          'border-transparent bg-transparent text-ink underline underline-offset-4 hover:text-accent',
      },
      size: {
        normal: 'min-h-10.5 px-5 text-body max-lg:min-h-11.5',
        small: 'min-h-8.5 px-3 text-label',
      },
    },
    defaultVariants: { variant: 'primary', size: 'normal' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonStyles> {
  /** Styles the single child, such as a link, instead of rendering a button. */
  readonly asChild?: boolean;
  /**
   * Makes the button unavailable but focusable (`aria-disabled`), with this sentence shown beside
   * it and linked as its description.
   */
  readonly disabledReason?: string;
}

export function Button({
  variant,
  size,
  asChild = false,
  disabledReason,
  className,
  type = 'button',
  onClick,
  ...props
}: ButtonProps) {
  const reasonId = useId();
  const classes = cn(buttonStyles({ variant, size }), className);
  if (asChild) return <Slot.Root className={classes} {...props} />;
  const refuse = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  };
  const refusal =
    disabledReason === undefined
      ? { onClick }
      : { 'aria-disabled': true, 'aria-describedby': reasonId, onClick: refuse };
  // One element in both states, so a button that becomes unavailable while focused keeps the focus.
  return (
    <>
      <button type={type} className={classes} {...refusal} {...props} />
      {disabledReason === undefined ? null : (
        <span id={reasonId} className="text-label text-muted">
          {disabledReason}
        </span>
      )}
    </>
  );
}
