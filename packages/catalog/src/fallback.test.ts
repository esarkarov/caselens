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
  it.each(['model_off', 'view_failed'] as const)(
    'builds a surface that passes validateSurface (%s)',
    (reason) => {
      const surface = buildFallbackSurface(summary, { surfaceId: 'ses_fallback', reason });
      expect(catalog.validateSurface(surface)).toEqual({ ok: true, value: surface });
      expect(surface.elements.facts?.props.items).toContainEqual({
        label: 'Subject',
        value: { kind: 'text', text: summary.subject },
      });
    },
  );

  it.each(['model_off', 'view_failed'] as const)(
    'is titled by what it lacks, not as unavailable (%s)',
    (reason) => {
      const surface = buildFallbackSurface(summary, { surfaceId: 'ses_fallback', reason });
      expect(surface.elements.notice?.props.title).toBe('No analysis in this view');
    },
  );

  it('says the model is off, and that asking again gives the same view', () => {
    const surface = buildFallbackSurface(summary, {
      surfaceId: 'ses_fallback',
      reason: 'model_off',
    });
    const notice = surface.elements['notice-text']?.props.text;
    expect(notice).toBe(
      'The AI model is switched off on this server. CaseLens made this view from the case record. It holds no analysis and no proposed action. Asking again gives the same view until the model is switched on.',
    );
    expect(notice).not.toMatch(/retry/i);
  });

  it("says the agent's view did not pass a check, without promising a retry", () => {
    const surface = buildFallbackSurface(summary, {
      surfaceId: 'ses_fallback',
      reason: 'view_failed',
    });
    const notice = surface.elements['notice-text']?.props.text;
    expect(notice).toBe(
      "CaseLens made this view from the case record, because the agent's view did not pass a check. It holds no analysis and no proposed action. You can ask again.",
    );
    expect(notice).not.toMatch(/retry/i);
  });

  it.each(['model_off', 'view_failed'] as const)(
    'holds no analysis and no proposed action (%s)',
    (reason) => {
      const surface = buildFallbackSurface(summary, { surfaceId: 'ses_fallback', reason });
      expect(Object.values(surface.elements).map((element) => element.type)).toEqual([
        'Stack',
        'Heading',
        'Card',
        'Text',
        'KeyValueList',
      ]);
    },
  );

  it('clips long values, handles empty strings and omits a missing order', () => {
    const surface = buildFallbackSurface(
      { ...summary, subject: 'x'.repeat(5000), customerRef: '  ', orderRef: null },
      { surfaceId: 'ses_fallback', rev: 7, reason: 'view_failed' },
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
        reason: 'view_failed',
      }),
    ).toThrow();
  });
});
