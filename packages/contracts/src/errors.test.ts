import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ErrorEnvelope, ErrorReason } from './errors';

const base = {
  code: 'service_unavailable',
  message: 'Runs cannot start.',
  requestId: 'req-1',
} as const;

describe('ErrorReason', () => {
  it('names only the reasons a client may act on', () => {
    expect(ErrorReason.options).toEqual(['prices_not_set', 'other_runs_active']);
  });
});

describe('ErrorEnvelope reason', () => {
  it('keeps a known reason', () => {
    const parsed = ErrorEnvelope.parse({ error: { ...base, reason: 'prices_not_set' } });
    expect(parsed.error.reason).toBe('prices_not_set');
  });

  it('reads an envelope without a reason as before', () => {
    const parsed = ErrorEnvelope.parse({ error: base });
    expect(parsed.error).toEqual(base);
    expect('reason' in parsed.error).toBe(false);
  });

  it('reads an unknown reason as absent and keeps the code, the message and the issues', () => {
    const issues = [{ path: '/content', message: 'Too long' }];
    for (const reason of ['prices_changed', 42, null, { kind: 'x' }]) {
      const parsed = ErrorEnvelope.safeParse({ error: { ...base, issues, reason } });
      expect(parsed.success, JSON.stringify(reason)).toBe(true);
      expect(parsed.data?.error).toEqual({ ...base, issues });
    }
  });

  it('is still read by a client built before the reason existed', () => {
    const before = z.object({ error: ErrorEnvelope.shape.error.omit({ reason: true }) });
    const parsed = before.safeParse({ error: { ...base, reason: 'prices_not_set' } });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.error).toEqual(base);
  });
});
