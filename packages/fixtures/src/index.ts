import type { CaseStatus, CaseType, PolicyLimits, Role } from '@caselens/contracts';

export const PACKAGE_NAME = '@caselens/fixtures';

export * from './business';

export interface FixtureUser {
  readonly key: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
}

export interface FixtureCase {
  readonly externalRef: string;
  readonly type: CaseType;
  readonly status: CaseStatus;
  readonly assigneeKey: string | null;
  readonly orderRef: string | null;
  readonly customerRef: string;
  readonly subject: string;
}

export interface FixtureClause {
  readonly clauseKey: string;
  readonly title: string;
  readonly text: string;
  readonly appliesTo: readonly CaseType[];
}

export interface FixturePolicy {
  readonly version: number;
  readonly limits: PolicyLimits;
  readonly clauses: readonly FixtureClause[];
}

export interface FixtureOrganization {
  readonly slug: string;
  readonly name: string;
  readonly creatorKey: string;
  readonly users: readonly FixtureUser[];
  readonly cases: readonly FixtureCase[];
  readonly policy: FixturePolicy;
}

export const DEFAULT_POLICY_LIMITS: PolicyLimits = {
  refundApprovalLimitMinor: { tier1: 5_000, tier2: 50_000, manager: 500_000, admin: 0 },
};

const CLAUSES: readonly FixtureClause[] = [
  {
    clauseKey: 'LD-1',
    title: 'Late delivery refund',
    text: 'If a shipment arrives more than five business days after the promised date, the customer may receive a refund of the shipping fee and up to 20% of the order value.',
    appliesTo: ['late_delivery'],
  },
  {
    clauseKey: 'DI-1',
    title: 'Damaged item',
    text: 'For items reported damaged within 30 days, offer a replacement or a full refund of the item price after a photo is provided.',
    appliesTo: ['damaged_item'],
  },
  {
    clauseKey: 'SEC-1',
    title: 'Account security flag',
    text: 'Cases with an active security flag are escalated to tier 2; no refund is issued and no account details are included in replies.',
    appliesTo: ['account_access'],
  },
  {
    clauseKey: 'GEN-1',
    title: 'Missing information',
    text: 'When the order or the customer cannot be identified, request the missing details before proposing any action.',
    appliesTo: ['missing_information', 'conflicting_events'],
  },
];

export const ORGANIZATIONS: readonly FixtureOrganization[] = [
  {
    slug: 'harbor-goods',
    name: 'Harbor Goods (synthetic)',
    creatorKey: 'harbor-admin',
    users: [
      { key: 'harbor-tier1', email: 'tier1@harbor.example', name: 'Avery Tier1', role: 'tier1' },
      { key: 'harbor-tier2', email: 'tier2@harbor.example', name: 'Blake Tier2', role: 'tier2' },
      {
        key: 'harbor-manager',
        email: 'manager@harbor.example',
        name: 'Casey Manager',
        role: 'manager',
      },
      { key: 'harbor-admin', email: 'admin@harbor.example', name: 'Dana Admin', role: 'admin' },
    ],
    cases: [
      {
        externalRef: 'HG-1001',
        type: 'late_delivery',
        status: 'open',
        assigneeKey: 'harbor-tier1',
        orderRef: 'ORD-8F3A21',
        customerRef: 'CUS-0001',
        subject: 'Why is order 8f3a21 late?',
      },
      {
        externalRef: 'HG-1002',
        type: 'damaged_item',
        status: 'open',
        assigneeKey: 'harbor-tier1',
        orderRef: 'ORD-91C0D4',
        customerRef: 'CUS-0002',
        subject: 'Lamp arrived with a cracked base',
      },
      {
        externalRef: 'HG-1003',
        type: 'account_access',
        status: 'pending',
        assigneeKey: 'harbor-tier2',
        orderRef: null,
        customerRef: 'CUS-0003',
        subject: 'Cannot sign in after password reset',
      },
      {
        externalRef: 'HG-1004',
        type: 'missing_information',
        status: 'open',
        assigneeKey: null,
        orderRef: null,
        customerRef: 'CUS-0004',
        subject: 'Refund request without an order number',
      },
      {
        externalRef: 'HG-1005',
        type: 'conflicting_events',
        status: 'resolved',
        assigneeKey: 'harbor-manager',
        orderRef: 'ORD-55B7E2',
        customerRef: 'CUS-0005',
        subject: 'Tracking says delivered, customer says not received',
      },
      {
        externalRef: 'HG-1006',
        type: 'late_delivery',
        status: 'closed',
        assigneeKey: 'harbor-tier2',
        orderRef: 'ORD-0A1B2C',
        customerRef: 'CUS-0006',
        subject: 'Delivery delayed by carrier strike',
      },
    ],
    policy: { version: 1, limits: DEFAULT_POLICY_LIMITS, clauses: CLAUSES },
  },
  {
    slug: 'pine-street',
    name: 'Pine Street Supply (synthetic)',
    creatorKey: 'pine-admin',
    users: [
      { key: 'pine-admin', email: 'admin@pine.example', name: 'Emery Admin', role: 'admin' },
      { key: 'pine-tier1', email: 'tier1@pine.example', name: 'Finley Tier1', role: 'tier1' },
    ],
    cases: [
      {
        externalRef: 'PS-2001',
        type: 'late_delivery',
        status: 'open',
        assigneeKey: 'pine-tier1',
        orderRef: 'ORD-PS0001',
        customerRef: 'CUS-1001',
        subject: 'Parcel stuck in transit for a week',
      },
      {
        externalRef: 'PS-2002',
        type: 'damaged_item',
        status: 'pending',
        assigneeKey: 'pine-tier1',
        orderRef: 'ORD-PS0002',
        customerRef: 'CUS-1002',
        subject: 'Shelf delivered with missing screws',
      },
      {
        externalRef: 'PS-2003',
        type: 'account_access',
        status: 'open',
        assigneeKey: null,
        orderRef: null,
        customerRef: 'CUS-1003',
        subject: 'Unrecognised login from a new device',
      },
      {
        externalRef: 'PS-2004',
        type: 'missing_information',
        status: 'open',
        assigneeKey: null,
        orderRef: null,
        customerRef: 'CUS-1004',
        subject: 'Customer wrote from a different email address',
      },
      {
        externalRef: 'PS-2005',
        type: 'conflicting_events',
        status: 'resolved',
        assigneeKey: 'pine-tier1',
        orderRef: 'ORD-PS0005',
        customerRef: 'CUS-1005',
        subject: 'Two delivery scans on the same day',
      },
      {
        externalRef: 'PS-2006',
        type: 'late_delivery',
        status: 'closed',
        assigneeKey: null,
        orderRef: 'ORD-PS0006',
        customerRef: 'CUS-1006',
        subject: 'Holiday backlog delay',
      },
    ],
    policy: { version: 1, limits: DEFAULT_POLICY_LIMITS, clauses: CLAUSES },
  },
];
