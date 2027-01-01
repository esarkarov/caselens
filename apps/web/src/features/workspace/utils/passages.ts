import type { Interaction } from '@caselens/contracts';

/**
 * The renderer's own rules for passages (`packages/renderer/src/passages.ts`), which it does not
 * export. `passages.test.tsx` renders a view and holds the two together.
 */
export const passageAnchor = (elementId: string): string => `passage-${elementId}`;

const SHOW_PASSAGE = 'caselens:show-passage';

/** Brings a passage of the case view into view and gives it the focus; its tab is opened first. */
export function showPassage(elementId: string): void {
  document
    .getElementById(passageAnchor(elementId))
    ?.dispatchEvent(new Event(SHOW_PASSAGE, { bubbles: true }));
}

const carries = ({ elementId, payload }: Interaction, field: HTMLTextAreaElement): boolean =>
  document.getElementById(passageAnchor(elementId))?.contains(field) === true &&
  payload !== null &&
  typeof payload === 'object' &&
  'body' in payload &&
  payload.body === field.value;

/**
 * Whether a person has changed a reply draft; the renderer marks the field and keeps its text. A
 * text that the `carried` request sends as it stands does not count: the agent works with it.
 */
export const hasUnsentReply = (carried: Interaction | null = null): boolean =>
  [...document.querySelectorAll<HTMLTextAreaElement>('textarea[data-unsent-reply]')].some(
    (field) => carried === null || !carries(carried, field),
  );
