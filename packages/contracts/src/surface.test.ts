import { describe, expect, it } from 'vitest';

import {
  ActionRef,
  BoundedJsonValue,
  Interaction,
  JsonPointer,
  LIMITS,
  Money,
  PolicyLimits,
  SurfaceOp,
} from './index';

describe('money', () => {
  it('is integer minor units plus a supported ISO 4217 code', () => {
    expect(Money.safeParse({ amountMinor: 4200, currency: 'USD' }).success).toBe(true);
    expect(Money.safeParse({ amountMinor: 42.5, currency: 'USD' }).success).toBe(false);
    expect(Money.safeParse({ amountMinor: -1, currency: 'EUR' }).success).toBe(false);
    expect(Money.safeParse({ amountMinor: 1, currency: 'JPY' }).success).toBe(false);
    expect(
      PolicyLimits.safeParse({
        refundApprovalLimitMinor: { tier1: 50.5, tier2: 1, manager: 1, admin: 0 },
      }).success,
    ).toBe(false);
  });
});

describe('surface primitives', () => {
  it('accepts only safe JSON Pointers', () => {
    expect(JsonPointer.safeParse('/filters/status').success).toBe(true);
    expect(JsonPointer.safeParse('/a~1b').success).toBe(true);
    for (const bad of [
      '',
      '/',
      'filters',
      '/__proto__/x',
      '/a/constructor',
      '/a/b/c/d/e/f/g/h/i',
    ]) {
      expect(JsonPointer.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('bounds JSON values and refuses forbidden keys', () => {
    expect(BoundedJsonValue.safeParse({ a: ['x', 1, null, true] }).success).toBe(true);
    expect(BoundedJsonValue.safeParse('x'.repeat(LIMITS.maxStringLength + 1)).success).toBe(false);
    expect(BoundedJsonValue.safeParse({ constructor: 1 }).success).toBe(false);
    expect(BoundedJsonValue.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
  });

  it('has exactly three op kinds', () => {
    expect(SurfaceOp.safeParse({ op: 'remove', id: 'a' }).success).toBe(true);
    expect(SurfaceOp.safeParse({ op: 'replace', id: 'a' }).success).toBe(false);
  });
});

describe('interactions', () => {
  it('lists catalogued action ids only and never routes local events', () => {
    expect(ActionRef.safeParse({ actionId: 'issueRefund', args: {} }).success).toBe(true);
    expect(ActionRef.safeParse({ actionId: 'runSql', args: {} }).success).toBe(false);
    const interaction = {
      surfaceId: 's1',
      rev: 3,
      elementId: 'card',
      event: 'approve',
      route: 'action',
      payload: null,
      clientEventId: globalThis.crypto.randomUUID(),
    };
    expect(Interaction.safeParse(interaction).success).toBe(true);
    expect(Interaction.safeParse({ ...interaction, route: 'local' }).success).toBe(false);
  });
});
