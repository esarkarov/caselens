import { describe, expect, it } from 'vitest';

import {
  ACTION_ARGS,
  ACTION_IDS,
  ActionOffer,
  ActionRecord,
  ActionRecordId,
  ActionRequest,
  ErrorCode,
  SessionActionsResponse,
  newId,
} from './index';

const idempotencyKey = globalThis.crypto.randomUUID();

const record = {
  id: newId('actionRecord'),
  sessionId: newId('session'),
  elementId: 'refund',
  actionId: 'issueRefund',
  args: { orderId: 'ORD-91C0D4', amountMinor: 5000, currency: 'USD' },
  status: 'executed',
  summary: 'Refund 50.00 USD on order ORD-91C0D4',
  requestedBy: { userId: 'user_1', name: 'Tess Tier' },
  createdAt: '2026-12-10T10:00:00.000Z',
  executedAt: '2026-12-10T10:00:01.000Z',
  denialReason: null,
  decisionReason: null,
  approval: null,
};

describe('action record ids', () => {
  it('use the act_ prefix and refuse other prefixes', () => {
    const id = newId('actionRecord');
    expect(id).toMatch(/^act_[0-9a-f]{32}$/);
    expect(ActionRecordId.safeParse(id).success).toBe(true);
    expect(ActionRecordId.safeParse(newId('run')).success).toBe(false);
  });
});

describe('ACTION_ARGS', () => {
  it('has one schema per action id', () => {
    expect(Object.keys(ACTION_ARGS).sort()).toEqual([...ACTION_IDS].sort());
  });

  it('parses without transforming and refuses unknown keys', () => {
    const body = '  Hello, the refund is on its way.  ';
    expect(ACTION_ARGS.sendReply.parse({ body })).toEqual({ body });
    expect(ACTION_ARGS.addNote.safeParse({ body, channel: 'email' }).success).toBe(false);
    expect(ACTION_ARGS.escalateCase.safeParse({ reason: 'x'.repeat(601) }).success).toBe(false);
  });

  it.each([
    ['a zero amount', { amountMinor: 0 }],
    ['a fractional amount', { amountMinor: 10.5 }],
    ['an amount as text', { amountMinor: '5000' }],
    ['an unknown currency', { currency: 'JPY' }],
    ['an empty order id', { orderId: '' }],
    ['an extra key', { note: 'and ship a new lamp' }],
  ])('refuses a refund with %s', (_label, change) => {
    const refund = { orderId: 'ORD-91C0D4', amountMinor: 5000, currency: 'USD' };
    expect(ACTION_ARGS.issueRefund.safeParse(refund).success).toBe(true);
    expect(ACTION_ARGS.issueRefund.safeParse({ ...refund, ...change }).success).toBe(false);
  });
});

describe('ActionRequest', () => {
  const request = {
    idempotencyKey,
    surfaceId: 's1',
    elementId: 'refund',
    args: { orderId: 'ORD-91C0D4', amountMinor: 5000, currency: 'USD' },
    surfaceRev: 3,
  };

  it('accepts the five fields and nothing else', () => {
    expect(ActionRequest.safeParse(request).success).toBe(true);
    expect(ActionRequest.safeParse({ ...request, actionId: 'issueRefund' }).success).toBe(false);
    expect(ActionRequest.safeParse({ ...request, idempotencyKey: 'key-1' }).success).toBe(false);
    expect(ActionRequest.safeParse({ ...request, surfaceRev: -1 }).success).toBe(false);
  });
});

describe('ActionRecord', () => {
  it('drops server-only fields from a response', () => {
    const parsed = ActionRecord.parse({
      ...record,
      organizationId: 'org_1',
      idempotencyKey,
      requestHash: 'a'.repeat(64),
      argsHash: 'b'.repeat(64),
      attempt: 1,
      result: { providerRef: 'r_1' },
    });
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(record).sort());
  });

  it('accepts a pending approval and refuses an unknown status', () => {
    const approval = {
      id: `apr_${'0'.repeat(32)}`,
      requiredRole: 'tier2',
      status: 'pending',
      expiresAt: '2026-12-11T10:00:00.000Z',
      decidedBy: null,
      decidedAt: null,
      reason: null,
    };
    expect(
      ActionRecord.safeParse({ ...record, status: 'pending_approval', approval }).success,
    ).toBe(true);
    expect(ActionRecord.safeParse({ ...record, status: 'done' }).success).toBe(false);
  });
});

describe('ActionOffer', () => {
  const offer = {
    elementId: 'refund',
    actionId: 'issueRefund',
    args: record.args,
    summary: null,
    requiredRole: null,
  };

  it.each([null, 'exceeds_refundable', 'already_requested', 'case_closed'])(
    'accepts blocked %s',
    (blocked) => {
      expect(ActionOffer.safeParse({ ...offer, blocked }).success).toBe(true);
    },
  );

  it('refuses another blocked value', () => {
    expect(ActionOffer.safeParse({ ...offer, blocked: 'busy' }).success).toBe(false);
  });

  it('lists the offers and records of a session without a surface', () => {
    expect(
      SessionActionsResponse.safeParse({ surfaceRev: null, offers: [], actions: [record] }).success,
    ).toBe(true);
  });
});

describe('action_denied', () => {
  it('is an error code', () => {
    expect(ErrorCode.safeParse('action_denied').success).toBe(true);
  });
});
