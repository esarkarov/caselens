import { CaseStatus, CaseType, PolicyLimits, ROLES } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { DEFAULT_POLICY_LIMITS, ORGANIZATIONS, PACKAGE_NAME } from './index';

describe('@caselens/fixtures', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/fixtures');
  });

  it('defines two organizations with unique slugs', () => {
    expect(ORGANIZATIONS).toHaveLength(2);
    expect(new Set(ORGANIZATIONS.map((org) => org.slug)).size).toBe(2);
  });

  it('covers all four roles in the first organization and a user in the second', () => {
    const [first, second] = ORGANIZATIONS;
    expect(first?.users.map((user) => user.role).sort()).toEqual([...ROLES].sort());
    expect(second?.users.length).toBeGreaterThanOrEqual(1);
  });

  it('uses unique synthetic e-mail addresses on reserved .example domains', () => {
    const emails = ORGANIZATIONS.flatMap((org) => org.users.map((user) => user.email));
    expect(new Set(emails).size).toBe(emails.length);
    expect(emails.every((email) => email.endsWith('.example'))).toBe(true);
  });

  it.each(ORGANIZATIONS.map((org) => [org.slug, org] as const))(
    '%s has about six valid cases assigned only to its own users',
    (_slug, org) => {
      const userKeys = new Set(org.users.map((user) => user.key));
      expect(org.cases.length).toBeGreaterThanOrEqual(6);
      expect(new Set(org.cases.map((c) => c.externalRef)).size).toBe(org.cases.length);
      expect(userKeys.has(org.creatorKey)).toBe(true);
      for (const fixtureCase of org.cases) {
        expect(CaseType.safeParse(fixtureCase.type).success).toBe(true);
        expect(CaseStatus.safeParse(fixtureCase.status).success).toBe(true);
        if (fixtureCase.assigneeKey !== null) {
          expect(userKeys.has(fixtureCase.assigneeKey)).toBe(true);
        }
      }
      expect(new Set(org.cases.map((c) => c.type)).size).toBeGreaterThan(2);
      expect(new Set(org.cases.map((c) => c.status)).size).toBeGreaterThan(2);
    },
  );

  it('sets the spec 3.5 refund limits (50.00 / 500.00 / 5,000.00, admin none)', () => {
    expect(PolicyLimits.parse(DEFAULT_POLICY_LIMITS)).toEqual({
      refundApprovalLimitMinor: { tier1: 5_000, tier2: 50_000, manager: 500_000, admin: 0 },
    });
    for (const org of ORGANIZATIONS) {
      expect(org.policy.clauses.length).toBeGreaterThanOrEqual(3);
    }
  });
});
