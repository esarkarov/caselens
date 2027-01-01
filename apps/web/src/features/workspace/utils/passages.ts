import type { Interaction } from '@caselens/contracts';

import type { UnsentChanges } from '../models/unsent-changes';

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

const isInPassage = (elementId: string, node: Node): boolean =>
  document.getElementById(passageAnchor(elementId))?.contains(node) === true;

type Carries = (payload: Interaction['payload'], marked: HTMLElement) => boolean;

const carriesText: Carries = (payload, field) =>
  field instanceof HTMLTextAreaElement &&
  payload !== null &&
  typeof payload === 'object' &&
  'body' in payload &&
  payload.body === field.value;

const carriesAnswers: Carries = (payload, form) =>
  JSON.stringify(payload) === form.dataset.unsentForm;

/**
 * What a person has changed in the case view; the renderer marks it and keeps the text. Content
 * that the `carried` request sends as it stands does not count: the agent works with it. Nor do
 * the answers of a form that the server accepted with the `delivered` request.
 */
export function unsentChanges(
  carried: Interaction | null = null,
  delivered: Interaction | null = null,
): UnsentChanges {
  const count = (selector: string, sent: readonly (Interaction | null)[], carries: Carries) =>
    [...document.querySelectorAll<HTMLElement>(selector)].filter(
      (marked) =>
        !sent.some(
          (request) =>
            request !== null &&
            isInPassage(request.elementId, marked) &&
            carries(request.payload, marked),
        ),
    ).length;
  return {
    reply: count('textarea[data-unsent-reply]', [carried], carriesText),
    note: count('textarea[data-unsent-note]', [carried], carriesText),
    form: count('form[data-unsent-form]', [carried, delivered], carriesAnswers),
  };
}
