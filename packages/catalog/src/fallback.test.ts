import type { CaseSummary } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { catalog } from './catalog';
import { buildFallbackSurface } from './fallback';

const summary: CaseSummary = {
  id: `cas_${'c'.repeat(32)}`,
  externalRef: 'HG-1042',
  type: 'late_delivery',
  status: 'open',
  subject: 'Where is my order? <script>alert(1)</script>',
  customerRef: 'cus_123',
  orderRef: 'ord_8f3a21',
};

describe('buildFallbackSurface', () => {
  it('builds a surface that passes validateSurface', () => {
    const surface = buildFallbackSurface(summary, { surfaceId: 'ses_fallback' });
    expect(catalog.validateSurface(surface)).toEqual({ ok: true, value: surface });
    expect(surface.elements.facts?.props.items).toContainEqual({
      label: 'Subject',
      value: { kind: 'text', text: summary.subject },
    });
  });

  it('does not promise a retry, which covers interrupted runs only', () => {
    const surface = buildFallbackSurface(summary, { surfaceId: 'ses_fallback' });
    const notice = surface.elements['notice-text']?.props.text;
    expect(notice).toBe(
      'The assistant could not build a tailored view for this case. The case facts are below. You can ask the assistant again with a new message, or continue manually.',
    );
    expect(notice).not.toMatch(/retry/i);
  });

  it('clips long values, handles empty strings and omits a missing order', () => {
    const surface = buildFallbackSurface(
      { ...summary, subject: 'x'.repeat(5000), customerRef: '  ', orderRef: null },
      { surfaceId: 'ses_fallback', rev: 7 },
    );
    expect(surface.rev).toBe(7);
    const items = surface.elements.facts?.props.items as {
      label: string;
      value: { text: string };
    }[];
    expect(items.map((item) => item.label)).not.toContain('Order');
    expect(items[0]?.value.text).toHaveLength(500);
    expect(items.find((item) => item.label === 'Customer')?.value.text).toBe('—');
  });

  it('rejects input that is not a case summary', () => {
    expect(() =>
      buildFallbackSurface({ ...summary, type: 'other' } as unknown as CaseSummary, {
        surfaceId: 'ses_fallback',
      }),
    ).toThrow();
  });
});
