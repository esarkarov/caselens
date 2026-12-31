'use client';

import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { useId, type ComponentProps, type MouseEvent, type ReactNode } from 'react';

import { cn } from '@/shared/ui/cn';
import { FOCUS_RING } from '@/shared/ui/focus-ring';
import { Spinner } from '@/shared/ui/spinner';

/** Design system sections 7 and 8; the renderer repeats these looks in its own `styles.ts`. */
const buttonStyles = cva(
  [
    'inline-flex items-center justify-center gap-2 rounded-control border-[1.5px] font-semibold whitespace-nowrap',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-ground disabled:text-muted',
    'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-ground aria-disabled:text-muted',
    // A button that waits for its request keeps its colours: it works and is not unavailable.
    'aria-busy:aria-disabled:cursor-progress',
    'motion-safe:transition-colors motion-safe:duration-120',
    FOCUS_RING,
  ],
  {
    variants: {
      variant: {
        primary:
          'border-accent bg-accent text-onacc hover:border-accenth hover:bg-accenth aria-busy:aria-disabled:border-accent aria-busy:aria-disabled:bg-accent aria-busy:aria-disabled:text-onacc',
        outline:
          'border-field bg-raise text-ink hover:border-ink aria-busy:aria-disabled:border-field aria-busy:aria-disabled:bg-raise aria-busy:aria-disabled:text-ink',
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
  /** What it says while its request runs, such as "Approving…". The button keeps room for it. */
  readonly pendingWords?: string;
  /** Its request is on its way: it keeps the focus, shows `pendingWords` and sends nothing more. */
  readonly pending?: boolean;
}

/**
 * The words of a button that also has others for its running request. The longer ones, drawn
 * unseen by CSS from the attribute, decide the width in both states; no reader meets them.
 */
function Words({
  pending,
  pendingWords,
  children,
}: Readonly<{ pending: boolean; pendingWords: string; children: ReactNode }>) {
  const other = pending ? (typeof children === 'string' ? children : '') : pendingWords;
  return (
    <span
      data-room-for={other}
      className={cn(
        'inline-grid justify-items-center after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-room-for)]',
        // The spinner and its gap.
        !pending && 'after:pl-6',
      )}
    >
      <span className="inline-flex items-center gap-2">
        {pending ? <Spinner /> : null}
        {pending ? pendingWords : children}
      </span>
    </span>
  );
}

export function Button({
  variant,
  size,
  asChild = false,
  disabledReason,
  pendingWords,
  pending = false,
  className,
  type = 'button',
  onClick,
  children,
  ...props
}: ButtonProps) {
  const reasonId = useId();
  const classes = cn(buttonStyles({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  const refuse = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
  };
  const refusal = pending
    ? { 'aria-disabled': true, 'aria-busy': true, onClick: refuse }
    : disabledReason === undefined
      ? { onClick }
      : { 'aria-disabled': true, 'aria-describedby': reasonId, onClick: refuse };
  // One element in every state, so a button that becomes unavailable while focused keeps the focus.
  return (
    <>
      <button type={type} className={classes} {...refusal} {...props}>
        {pendingWords === undefined ? (
          children
        ) : (
          <Words pending={pending} pendingWords={pendingWords}>
            {children}
          </Words>
        )}
      </button>
      {disabledReason === undefined ? null : (
        <span id={reasonId} className="text-label text-muted">
          {disabledReason}
        </span>
      )}
    </>
  );
}
