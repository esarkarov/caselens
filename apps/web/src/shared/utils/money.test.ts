import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatMinor } from './money';

describe('formatMinor', () => {
  it.each([
    [5000, 'USD', '50.00 USD'],
    [5000, null, '50.00'],
    [500_000, 'EUR', '5000.00 EUR'],
    [1, 'GBP', '0.01 GBP'],
    [0, null, '0.00'],
  ] as const)('%d %s is %s', (minor, currency, words) => {
    expect(formatMinor(minor, currency)).toBe(words);
  });

  describe('when the contracts count other decimals', () => {
    afterEach(() => {
      vi.doUnmock('@caselens/contracts');
      vi.resetModules();
    });

    it.each([
      [3, '5.000 USD'],
      [0, '5000 USD'],
    ])('follows %d decimals', async (digits, words) => {
      vi.resetModules();
      vi.doMock('@caselens/contracts', async (load) => ({
        ...(await load<object>()),
        CURRENCY_MINOR_DIGITS: digits,
      }));
      const fresh = await import('./money');

      expect(fresh.formatMinor(5000, 'USD')).toBe(words);
    });
  });
});
