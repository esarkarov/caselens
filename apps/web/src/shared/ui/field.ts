import { FOCUS_RING } from '@/shared/ui/focus-ring';

/** A text field, text area or select: the `field` boundary, `bad` when invalid. */
export const FIELD = `rounded-control border-[1.5px] border-field bg-sheet px-3 py-2 text-body text-ink aria-invalid:border-bad ${FOCUS_RING}`;

export const FIELD_LABEL = 'text-label font-semibold text-ink';
