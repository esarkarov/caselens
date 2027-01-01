/**
 * Whether the next model request must not be sent. Its size is known only after it was answered,
 * so it is taken to be at least as large as the previous one, whose messages it repeats.
 */
export function nextRequestPassesBudget(
  usedInputTokens: number,
  previousRequestTokens: number,
  maxInputTokens: number,
): boolean {
  return usedInputTokens + previousRequestTokens > maxInputTokens;
}
