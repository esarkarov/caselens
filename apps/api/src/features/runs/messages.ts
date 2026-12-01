import type { RunErrorCode, RunPhase } from '@caselens/contracts';

export const PHASE_LABELS: Readonly<Record<RunPhase | 'repairing', string>> = {
  gathering: 'Gathering case facts',
  analyzing: 'Analyzing the evidence',
  composing: 'Building the case view',
  validating: 'Checking the case view',
  repairing: 'Repairing the case view',
};

export const ERROR_MESSAGES: Readonly<Record<RunErrorCode, string>> = {
  budget_exceeded: 'The run reached its step, tool-call or token limit.',
  timeout: 'The run took too long and was stopped.',
  tool_failed: 'A data lookup failed.',
  provider_error: 'The model provider returned an error.',
  surface_invalid: 'The assistant could not build a valid case view, so a basic view is shown.',
  interrupted: 'The run was interrupted. You can retry it.',
  internal_error: 'The run failed unexpectedly.',
};

export const FALLBACK_SURFACE_ID = 'case-view';
