import { DenialReason, RunErrorCode, RunPhase, RunStatus } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { AUDIT_TYPES, entryDetails, typeWords } from './audit-words';

const factsOf = (details: Parameters<typeof entryDetails>[0]['details']) =>
  entryDetails({ details }).facts.map(({ label, value }) => `${label}: ${value}`);

describe('typeWords', () => {
  it('has words of its own for every type of the filter', () => {
    expect(AUDIT_TYPES).toHaveLength(18);
    for (const type of AUDIT_TYPES) expect(typeWords(type)).not.toMatch(/[._]|another kind/);
  });

  it('keeps the code of a type it does not know', () => {
    expect(typeWords('export.created')).toBe('Entry of another kind (export.created)');
  });
});

describe('entryDetails', () => {
  it('says that a run is ready for a person, not "awaiting user"', () => {
    expect(factsOf({ status: 'awaiting_user', errorCode: null })).toEqual([
      'Result: ready for a person to review',
    ]);
  });

  it.each([
    ['status', RunStatus.options],
    ['errorCode', RunErrorCode.options],
    ['phase', RunPhase.options],
    ['resumedFrom', RunPhase.options],
    ['reason', DenialReason.options],
    ['decision', ['approve', 'reject']],
    ['by', ['requester']],
    ['stage', ['approval']],
  ])('has words for every value of %s', (key, values) => {
    for (const value of values) {
      const [fact] = entryDetails({ details: { [key]: value } }).facts;
      expect(fact?.value).toBeTruthy();
      expect(fact?.value).not.toContain('_');
    }
  });

  it.each([
    'unknown_surface',
    'unknown_element',
    'differing_arguments',
    'replay_mismatch',
    'self_approval',
    'approver_limit',
    'not_requester',
    'not_admin',
    'last_admin',
    'own_role',
  ])('says why something was refused as %s', (code) => {
    expect(factsOf({ reason: code })[0]).not.toBe(`Reason: ${code.replaceAll('_', ' ')}`);
  });

  it('tells the terms of an approval in words and keeps the ids apart', () => {
    const versionId = 'version-1';
    const terms = entryDetails({
      details: {
        policy: { versionId, refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000 } },
        committedRefundMinor: 0,
        requiredRole: 'tier2',
        actionId: 'issueRefund',
      },
    });

    expect(terms.facts).toEqual([
      { label: 'Action', value: 'Refund' },
      { label: 'Needed approval by', value: 'Tier 2 agent' },
      { label: 'Already refunded on the order', value: '0.00' },
      { label: 'Limits at that time', value: 'Tier 1 agent 50.00; Tier 2 agent 500.00' },
    ]);
    expect(terms.ids).toEqual([{ label: 'Policy version', value: versionId }]);
  });

  it('shows a detail, a code and a shape it does not know as they are stored', () => {
    expect(
      factsOf({
        status: 'paused_by_owner',
        actionId: 'sendParcel',
        requiredRole: 'auditor',
        committedRefundMinor: 'much',
        shipping_zone: 'north',
        parts: [1, 2],
        checked: false,
      }),
    ).toEqual([
      'Action: sendParcel',
      'Needed approval by: auditor',
      'Already refunded on the order: much',
      'Result: paused by owner',
      'shipping zone: north',
      'parts: [1,2]',
      'checked: false',
    ]);
  });

  it('says nothing for an entry without details', () => {
    expect(entryDetails({ details: {} })).toEqual({ facts: [], ids: [] });
  });
});
