import type { RunUsage } from '@caselens/contracts';

export interface ModelPrices {
  readonly inputMicrosPerMillionTokens: number;
  readonly outputMicrosPerMillionTokens: number;
}

export function estimateCostMicros(
  usage: RunUsage,
  prices: ModelPrices | undefined,
): number | null {
  if (prices === undefined) return null;
  const micros =
    (usage.inputTokens * prices.inputMicrosPerMillionTokens +
      usage.outputTokens * prices.outputMicrosPerMillionTokens) /
    1_000_000;
  return Math.round(micros);
}
