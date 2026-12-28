import type { SurfaceOrigin } from '@caselens/contracts';

/** Shown above the case view, live and in the replay. `null` claims nothing. */
export const SURFACE_CAPTIONS: Readonly<Record<SurfaceOrigin, string | null>> = {
  agent: 'Composed by the AI agent. The server checked its form, not its claims.',
  template_model_off: 'Made by CaseLens from the case record.',
  template_view_failed: 'Made by CaseLens from the case record.',
  unknown: null,
};
