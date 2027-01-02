import { newId, type PolicyVersionSummary } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { canApprove, policyOfRequest } from './approver-rules';

const REQUESTED_AT = '2026-12-14T09:30:00.000Z';

const policy = (changes: Partial<PolicyVersionSummary> = {}): PolicyVersionSummary => ({
  id: newId('policyVersion'),
  version: 3,
  status: 'active',
  limits: {
    refundApprovalLimitMinor: { tier1: 5000, tier2: 50_000, manager: 500_000, admin: 0 },
  },
  createdAt: '2026-12-01T00:00:00.000Z',
  ...changes,
});

describe('canApprove', () => {
  it.each([
    ['tier1', 'tier2', false],
    ['tier2', 'tier2', true],
    ['manager', 'tier2', true],
    ['admin', 'tier2', false],
    ['tier1', 'manager', false],
    ['tier2', 'manager', false],
    ['manager', 'manager', true],
    ['admin', 'manager', false],
  ] as const)('of %s for a request that needs %s is %s', (role, requiredRole, expected) => {
    expect(canApprove(role, requiredRole)).toBe(expected);
  });
});

describe('policyOfRequest', () => {
  const { action } = createApprovalRequest();

  it.each([
    ['before the request', '2026-12-01T00:00:00.000Z'],
    ['at the same moment', REQUESTED_AT],
  ])('is the active version made %s', (_, createdAt) => {
    const active = policy({ createdAt });
    expect(policyOfRequest([policy({ status: 'retired' }), active], action)).toBe(active);
  });

  it.each([
    ['the versions are not there', undefined],
    ['no version is active', [policy({ status: 'retired' })]],
    ['the active version is newer', [policy({ createdAt: '2026-12-14T09:30:00.001Z' })]],
  ])('is unknown when %s', (_, policies) => {
    expect(policyOfRequest(policies, action)).toBeNull();
  });

  it.each([
    ['sendReply', { body: 'Hello' }],
    ['escalateCase', { reason: 'Fraud' }],
    ['addNote', { body: 'Called' }],
  ] as const)('is none for %s: only refunds have limits', (actionId, args) => {
    const request = createApprovalRequest({ action: { actionId, args } });
    expect(policyOfRequest([policy()], request.action)).toBeNull();
  });
});
