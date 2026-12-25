import type { ReactNode } from 'react';

/** With its punctuation. A longer one may break, so that it never makes the page wider. */
const HELD = /((?<!\S)(?=\S*-)(?=\S*\d)\S{1,20}(?!\S))/;
const FITS_A_PHONE = 14;

/**
 * Keeps an order number or a date on one line. The text stays as it is, so a copy has the same
 * characters. The web app has the same rule for its own texts.
 */
export function unbroken(text: string): ReactNode {
  const parts = text.split(HELD);
  if (parts.length === 1) return text;
  return parts.map((part, at) =>
    at % 2 === 0 ? (
      part
    ) : (
      <span
        key={at}
        className={
          part.length <= FITS_A_PHONE
            ? 'whitespace-nowrap'
            : '@min-[440px]/surface:whitespace-nowrap'
        }
      >
        {part}
      </span>
    ),
  );
}
