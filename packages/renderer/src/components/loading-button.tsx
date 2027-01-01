import { BUTTON, cx } from './styles';

const LOADING = 'Loading…';

interface LoadingButtonProps {
  readonly label: string;
  /** Its own read is running: it keeps the focus and its colours, and asks for nothing more. */
  readonly loading: boolean;
  readonly disabled?: boolean;
  readonly onClick: () => void;
}

/**
 * A button that reads more rows. The component itself waits for them, so it knows that the read is
 * running. A command of a card does not know that: the host may still be asking the person.
 */
export function LoadingButton({ label, loading, disabled, onClick }: LoadingButtonProps) {
  return (
    <button
      type="button"
      className={cx(
        BUTTON.outline,
        'w-fit aria-busy:aria-disabled:cursor-progress aria-busy:aria-disabled:border-field aria-busy:aria-disabled:bg-raise aria-busy:aria-disabled:text-ink',
      )}
      disabled={disabled}
      aria-disabled={loading ? true : undefined}
      aria-busy={loading ? true : undefined}
      onClick={loading ? undefined : onClick}
    >
      {/* The words that are not shown keep their room, drawn by CSS, so the width never changes. */}
      <span
        data-room-for={loading ? label : LOADING}
        className={cx(
          'inline-grid justify-items-center after:invisible after:h-0 after:overflow-hidden after:content-[attr(data-room-for)]',
          !loading && 'after:pl-6',
        )}
      >
        <span className="inline-flex items-center gap-2">
          {loading && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="size-4 shrink-0 motion-safe:animate-spin"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.7}
              strokeLinecap="round"
            >
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
          )}
          {loading ? LOADING : label}
        </span>
      </span>
    </button>
  );
}
