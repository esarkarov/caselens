import { describe, expect, it } from 'vitest';

import { AuditEntry, ListAuditQuery, ListAuditResponse, newId } from './index';

const entry = () => ({
  id: newId('audit'),
  createdAt: '2026-12-14T10:00:00.000Z',
  type: 'approval.approved',
  actor: { userId: 'user_1', name: 'Blake Tier2' },
  subjectType: 'approval',
  subjectId: newId('approval'),
  sessionId: newId('session'),
  caseId: newId('case'),
  requestId: 'req-1',
  details: { actionId: 'issueRefund' },
});

describe('ListAuditQuery', () => {
  it('pages by default and takes the five filters', () => {
    const sessionId = newId('session');
    expect(ListAuditQuery.parse({})).toEqual({ limit: 25 });
    const filters = {
      type: 'run.started',
      actor: 'user_1',
      sessionId,
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T00:00:00.000Z',
    };
    expect(ListAuditQuery.parse({ ...filters, limit: '100' })).toEqual({ ...filters, limit: 100 });
  });

  it.each([
    ['a limit over 100', { limit: '101' }],
    ['an empty type', { type: '' }],
    ['a type over 64 characters', { type: 'x'.repeat(65) }],
    ['another kind of id as the session', { sessionId: newId('case') }],
    ['a time that is not ISO', { from: 'yesterday' }],
    ['an organization', { organizationId: 'org_1' }],
  ])('refuses %s', (_label, query) => {
    expect(ListAuditQuery.safeParse(query).success).toBe(false);
  });
});

describe('AuditEntry', () => {
  it('accepts a system entry without a session', () => {
    expect(
      AuditEntry.safeParse({ ...entry(), actor: null, sessionId: null, caseId: null }).success,
    ).toBe(true);
  });

  it.each([
    ['a server-only field', { organizationId: 'org_1' }],
    ['a subject id over 200 characters', { subjectId: 'x'.repeat(201) }],
    ['a detail over 4000 characters', { details: { note: 'x'.repeat(4001) } }],
    ['a forbidden detail key', { details: { constructor: 1 } }],
  ])('refuses %s', (_label, patch) => {
    expect(AuditEntry.safeParse({ ...entry(), ...patch }).success).toBe(false);
  });
});

describe('ListAuditResponse', () => {
  it('holds at most 100 entries and a cursor', () => {
    const items = (count: number) => Array.from({ length: count }, entry);
    expect(ListAuditResponse.safeParse({ items: items(100), nextCursor: 'c' }).success).toBe(true);
    expect(ListAuditResponse.safeParse({ items: items(101), nextCursor: null }).success).toBe(
      false,
    );
    expect(ListAuditResponse.safeParse({ items: [], nextCursor: null, total: 0 }).success).toBe(
      false,
    );
  });
});
