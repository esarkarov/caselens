import { describe, expect, it } from 'vitest';

import { estimateCostMicros } from './cost';
import { AGENT_PROVIDERS, createLanguageModel } from './model';

describe('createLanguageModel', () => {
  it('builds an explicit provider model instance, never a string id', () => {
    const configured = createLanguageModel({
      provider: 'anthropic',
      model: 'claude-test-model',
      apiKey: 'dummy-key',
    });

    expect(typeof configured.model).toBe('object');
    expect(configured.model).toMatchObject({ modelId: 'claude-test-model' });
    expect(configured.name).toBe('anthropic:claude-test-model');
    expect(AGENT_PROVIDERS).toEqual(['anthropic']);
  });

  it('does not put the key in the model name', () => {
    const configured = createLanguageModel({
      provider: 'anthropic',
      model: 'm',
      apiKey: 'sk-do-not-print',
    });

    expect(configured.name).not.toContain('sk-do-not-print');
  });
});

describe('estimateCostMicros', () => {
  const usage = { inputTokens: 400, outputTokens: 80 };

  it('is null when no prices are configured', () => {
    expect(estimateCostMicros(usage, undefined)).toBeNull();
  });

  it('prices input and output tokens in micro-units per million tokens', () => {
    expect(
      estimateCostMicros(usage, {
        inputMicrosPerMillionTokens: 3_000_000,
        outputMicrosPerMillionTokens: 15_000_000,
      }),
    ).toBe(2_400);
  });

  it('rounds to a whole micro-unit', () => {
    expect(
      estimateCostMicros(
        { inputTokens: 1, outputTokens: 0 },
        { inputMicrosPerMillionTokens: 1_500_000, outputMicrosPerMillionTokens: 0 },
      ),
    ).toBe(2);
  });

  it("prices the owner's live run of 2026-12-24 at the list prices of that day", () => {
    expect(
      estimateCostMicros(
        { inputTokens: 53_111, outputTokens: 2_183 },
        { inputMicrosPerMillionTokens: 2_000_000, outputMicrosPerMillionTokens: 10_000_000 },
      ),
    ).toBe(128_052);
  });

  it('stays exact where a floating-point product would lose units', () => {
    expect(
      estimateCostMicros(
        { inputTokens: 12_462_773_689, outputTokens: 0 },
        { inputMicrosPerMillionTokens: 1_008_791, outputMicrosPerMillionTokens: 0 },
      ),
    ).toBe(12_572_333_932);
  });
});
