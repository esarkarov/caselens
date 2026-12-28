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

/** Whether a person has changed a reply draft; the renderer marks the field and keeps its text. */
export const hasUnsentReply = (): boolean => document.querySelector('[data-unsent-reply]') !== null;
