/** The end of a text that was cut. */
export const CUT_MARK = '…';

/** The customer's own words, the message and the subject, reach the model whole up to this length. */
export const MAX_CUSTOMER_TEXT_CHARS = 4_000;

/** At most `limit` characters, the mark included, and never half of a surrogate pair. */
export function cutText(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const end = limit - CUT_MARK.length;
  const splitsPair = (text.codePointAt(end - 1) ?? 0) > 0xffff;
  return text.slice(0, splitsPair ? end - 1 : end) + CUT_MARK;
}
