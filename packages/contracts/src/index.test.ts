import { describe, expect, it } from 'vitest';

import {
  CaseId,
  DEFAULT_ORGANIZATION_SETTINGS,
  ErrorEnvelope,
  ListCasesQuery,
  OrganizationSettings,
  PACKAGE_NAME,
  PolicyLimits,
  Principal,
  SessionId,
  newId,
} from './index';

describe('@caselens/contracts public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/contracts');
  });
});

describe('prefixed ids', () => {
  it('generates ids that match their own schema only', () => {
    const id = newId('case');
    expect(id).toMatch(/^cas_[0-9a-f]{32}$/);
    expect(CaseId.safeParse(id).success).toBe(true);
    expect(SessionId.safeParse(id).success).toBe(false);
  });

  it('rejects malformed ids', () => {
    expect(CaseId.safeParse('cas_123').success).toBe(false);
    expect(CaseId.safeParse(`cas_${'G'.repeat(32)}`).success).toBe(false);
  });
});

describe('Principal', () => {
  it('accepts exactly the four product roles', () => {
    const base = { userId: 'u1', organizationId: 'o1' };
    for (const role of ['tier1', 'tier2', 'manager', 'admin']) {
      expect(Principal.safeParse({ ...base, role }).success).toBe(true);
    }
    expect(Principal.safeParse({ ...base, role: 'owner' }).success).toBe(false);
    expect(Principal.safeParse({ ...base, role: 'tier1,manager' }).success).toBe(false);
  });
});

describe('ErrorEnvelope', () => {
  it('accepts only stable codes', () => {
    const envelope = { error: { code: 'not_found', message: 'Not found', requestId: 'r1' } };
    expect(ErrorEnvelope.safeParse(envelope).success).toBe(true);
    expect(
      ErrorEnvelope.safeParse({ error: { ...envelope.error, code: 'NOT_FOUND' } }).success,
    ).toBe(false);
  });
});

describe('ListCasesQuery', () => {
  it('coerces the limit and applies the default', () => {
    expect(ListCasesQuery.parse({}).limit).toBe(25);
    expect(ListCasesQuery.parse({ limit: '10' }).limit).toBe(10);
    expect(ListCasesQuery.safeParse({ limit: '1000' }).success).toBe(false);
    expect(ListCasesQuery.safeParse({ status: 'archived' }).success).toBe(false);
  });
});

describe('defaults and limits', () => {
  it('ships valid organization settings defaults', () => {
    expect(OrganizationSettings.parse(DEFAULT_ORGANIZATION_SETTINGS)).toEqual(
      DEFAULT_ORGANIZATION_SETTINGS,
    );
  });

  it('requires a limit for every role', () => {
    expect(
      PolicyLimits.safeParse({ refundApprovalLimitMinor: { tier1: 5000, tier2: 50000 } }).success,
    ).toBe(false);
  });
});
