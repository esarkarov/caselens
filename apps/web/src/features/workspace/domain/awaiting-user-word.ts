import type { SurfaceOrigin } from '@caselens/contracts';

const AWAITING_USER_WORDS: Readonly<Record<SurfaceOrigin, string>> = {
  agent: 'Ready for you to review',
  template_model_off: 'Finished without the AI model',
  template_view_failed: 'Finished',
  unknown: 'Finished',
};

/** The status of a run that waits for the person, named after the view on screen. */
export const awaitingUserWord = (origin: SurfaceOrigin | null): string =>
  AWAITING_USER_WORDS[origin ?? 'unknown'];
