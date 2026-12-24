import { describe, expect, it } from 'vitest';

import { MODEL_CALLS_OFF } from '../../platform/config';
import { deriveSurfaceOrigin, type RunFacts } from './surface-origin';

const run = (facts: Partial<RunFacts> = {}): RunFacts => ({
  model: 'fake',
  errorCode: null,
  lastSnapshotSeq: 9,
  ...facts,
});

describe('deriveSurfaceOrigin, for a view stored without its origin', () => {
  it('claims nothing for a view without a run', () => {
    expect(deriveSurfaceOrigin(9, null)).toBe('unknown');
  });

  it('names the template of a run made with the model switched off', () => {
    expect(deriveSurfaceOrigin(9, run({ model: MODEL_CALLS_OFF }))).toBe('template_model_off');
  });

  it("names the template that replaced the agent's view, as the last view of that run", () => {
    expect(deriveSurfaceOrigin(9, run({ errorCode: 'surface_invalid' }))).toBe(
      'template_view_failed',
    );
  });

  it('gives an earlier view of a run that later failed its view to the agent', () => {
    expect(deriveSurfaceOrigin(4, run({ errorCode: 'surface_invalid' }))).toBe('agent');
  });

  it.each(['fake', 'anthropic:claude-test', 'scripted'])(
    'gives a view of a run with the runner %s to the agent',
    (model) => {
      expect(deriveSurfaceOrigin(9, run({ model }))).toBe('agent');
    },
  );

  it.each(['timeout', 'budget_exceeded', 'provider_error', 'interrupted', null] as const)(
    'gives the last view of a run that ended with %s to the agent',
    (errorCode) => {
      expect(deriveSurfaceOrigin(9, run({ errorCode }))).toBe('agent');
    },
  );
});
