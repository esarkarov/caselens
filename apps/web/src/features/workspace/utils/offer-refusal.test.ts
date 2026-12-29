import { newId, type ActionRecord, type ActionStatus } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { sessionId } from '../testing/fake-event-source';
import { refusalOf } from './offer-refusal';

const SUMMARY = 'Refund 6.00 USD on order ORD-8F3A21';
const action = {
  actionId: 'issueRefund',
  args: { orderId: 'ORD-8F3A21', amountMinor: 600, currency: 'USD' },
} as const;

const offer = (blocked: string | null, summary: string | null = SUMMARY) => ({
  ...action,
  summary,
  blocked,
});

const record = (status: ActionStatus, patch: Partial<ActionRecord> = {}): ActionRecord => ({
  id: newId('actionRecord'),
  sessionId,
  elementId: 'refund',
  ...action,
  status,
  summary: SUMMARY,
  requestedBy: { userId: globalThis.crypto.randomUUID(), name: 'Tess Tier' },
  createdAt: '2026-12-25T14:00:00.000Z',
  executedAt: status === 'executed' ? '2026-12-25T14:03:00.000Z' : null,
  denialReason: null,
  decisionReason: null,
  approval: null,
  ...patch,
});

describe('why the server would not take an offer', () => {
  it('is nothing for an offer it would take', () => {
    expect(refusalOf(offer(null), [record('failed')])).toBeNull();
  });

  it.each<[ActionStatus, string]>([
    ['executed', 'Already done on 25 Dec 2026, 14:03 UTC. It cannot be requested again.'],
    ['pending_approval', 'Already requested. It is waiting for approval.'],
    ['executing', 'Already approved. It is being carried out.'],
  ])('leaves out a summary the server did not give, when it is %s', (status, words) => {
    const requested = record(status, { summary: null });
    expect(refusalOf(offer('already_requested', null), [requested])).toBe(words);
  });

  it('leaves out the summary and the time when nothing is known of the request', () => {
    expect(refusalOf(offer('already_requested', null), [])).toBe('Already requested.');
    expect(refusalOf(offer('already_requested'), [record('executed', { executedAt: null })])).toBe(
      `Already done: ${SUMMARY}. It cannot be requested again.`,
    );
  });

  it('reads the request of the same action and values, not a settled or another one', () => {
    const others = [
      record('rejected'),
      record('executed', { args: { ...action.args, amountMinor: 700 } }),
      record('pending_approval'),
    ];
    expect(refusalOf(offer('already_requested'), others)).toBe(
      `Already requested: ${SUMMARY}. It is waiting for approval.`,
    );
  });

  it('does not show a code it does not know', () => {
    for (const code of ['some_new_reason', 'toString']) {
      expect(refusalOf(offer(code), [])).toBe(
        'Not available. The server did not accept this action.',
      );
    }
  });

  it('prefers what the server says over what this page remembers', () => {
    expect(refusalOf(offer('case_closed'), [], true)).toBe('Not available: the case is closed.');
    expect(refusalOf(offer(null), [], true)).toBe(
      'Not available: the server already answered this proposal.',
    );
  });
});
