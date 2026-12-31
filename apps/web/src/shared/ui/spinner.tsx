import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';

const spinnerStyles = cva('shrink-0 motion-safe:animate-spin', {
  variants: {
    size: {
      /** Beside a label, such as "Updating…". */
      small: 'size-3.5',
      /** In a button. */
      normal: 'size-4',
      /** In the place of the icon of a message. */
      large: 'size-5',
    },
  },
  defaultVariants: { size: 'normal' },
});

/**
 * The one spinner of the app, in the colour of the words beside it. Those say what is happening:
 * without motion it is a still, open ring. A page that loads for the first time has a skeleton.
 */
export const Spinner = ({ size }: VariantProps<typeof spinnerStyles>) => (
  <LoaderCircle aria-hidden="true" className={spinnerStyles({ size })} strokeWidth={1.7} />
);
