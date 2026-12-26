import { describe, expect, it } from 'vitest';

import { formatCell, formatMoney } from './format';
import { safeHref } from './safe-href';

const hosts = new Set(['help.example.test']);

describe('safeHref', () => {
  it('allows relative paths and allowlisted https hosts', () => {
    expect(safeHref('/cases/cas_1?tab=evidence', hosts)).toBe('/cases/cas_1?tab=evidence');
    expect(safeHref('https://help.example.test/refunds', hosts)).toBe(
      'https://help.example.test/refunds',
    );
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//evil.test/x',
    '/\\evil.test/x',
    'http://help.example.test/x',
    'https://evil.test/x',
    'https://help.example.test.evil.test/x',
    'https://user:pass@help.example.test/x',
    'relative/path',
    '',
  ])('rejects %j', (href) => {
    expect(safeHref(href, hosts)).toBeNull();
  });
});

describe('money and cell formatting', () => {
  it('formats integer minor units with the currency, never through floats', () => {
    expect(formatMoney({ amountMinor: 4200, currency: 'USD' })).toBe('42.00 USD');
    expect(formatMoney({ amountMinor: 5, currency: 'GBP' })).toBe('0.05 GBP');
    expect(formatMoney({ amountMinor: 123_456_789, currency: 'EUR' })).toBe('1234567.89 EUR');
    expect(formatMoney({ amountMinor: Number.MAX_SAFE_INTEGER, currency: 'USD' })).toBe(
      '90071992547409.91 USD',
    );
  });

  it('shows a dash for values that do not match the column kind', () => {
    expect(formatCell('money', { amountMinor: 1.5, currency: 'USD' })).toBe('—');
    expect(formatCell('number', 'many')).toBe('—');
    expect(formatCell('text', { nested: true })).toBe('—');
    expect(formatCell('date', '2026-11-20')).toBe('20 Nov 2026');
    expect(formatCell('text', null)).toBe('—');
  });
});
