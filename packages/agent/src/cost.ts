import type { RunUsage } from '@caselens/contracts';

export interface ModelPrices {
  readonly inputMicrosPerMillionTokens: number;
  readonly outputMicrosPerMillionTokens: number;
}

const MILLION = 1_000_000n;

/**
 * Micro-units of the prices' currency, rounded half up, in integer arithmetic. The usage is what
 * the provider reports: input with any cached tokens, output with any thinking tokens.
 */
export function estimateCostMicros(
  usage: RunUsage,
  prices: ModelPrices | undefined,
): number | null {
  if (prices === undefined) return null;
  const scaled =
    BigInt(usage.inputTokens) * BigInt(prices.inputMicrosPerMillionTokens) +
    BigInt(usage.outputTokens) * BigInt(prices.outputMicrosPerMillionTokens);
  return Number((scaled + MILLION / 2n) / MILLION);
}
