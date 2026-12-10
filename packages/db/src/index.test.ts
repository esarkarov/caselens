import { existsSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { MIGRATIONS_FOLDER, PACKAGE_NAME, isUniqueViolation, parseAppRole, schema } from './index';

const ADMIN = 'postgres://owner:owner-password-123@127.0.0.1:5432/caselens';

describe('@caselens/db public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/db');
  });

  it('defines only the Phase 2, 4 and 6 product tables plus the Better Auth tables', () => {
    expect(Object.keys(schema).sort()).toEqual(
      [
        'account',
        'actions',
        'approvals',
        'auditLog',
        'cases',
        'datasetRows',
        'datasets',
        'events',
        'invitation',
        'member',
        'messages',
        'organization',
        'organizationSettings',
        'policyClauses',
        'policyVersions',
        'runs',
        'session',
        'sessions',
        'surfaces',
        'toolExecutions',
        'user',
        'verification',
      ].sort(),
    );
  });

  it('ships committed SQL migrations', () => {
    expect(existsSync(MIGRATIONS_FOLDER)).toBe(true);
    expect(readdirSync(MIGRATIONS_FOLDER).some((file) => file.endsWith('.sql'))).toBe(true);
  });
});

describe('parseAppRole', () => {
  it('extracts the role, password and database from the application URL', () => {
    expect(
      parseAppRole('postgres://caselens_app:s%40fe-password-1@127.0.0.1:5432/caselens', ADMIN),
    ).toEqual({ role: 'caselens_app', password: 's@fe-password-1', database: 'caselens' });
  });

  it.each([
    ['the owner role', 'postgres://owner:another-password-1@h/caselens', /must differ/],
    ['an unsafe role name', 'postgres://App-Role:another-password-1@h/caselens', /role name/],
    ['a short password', 'postgres://caselens_app:short@h/caselens', /at least 12/],
    ['another database', 'postgres://caselens_app:another-password-1@h/other', /same database/],
  ])('rejects %s', (_label, url, message) => {
    expect(() => parseAppRole(url, ADMIN)).toThrow(message);
  });
});

describe('isUniqueViolation', () => {
  const violation = (constraint: string) =>
    Object.assign(new Error('duplicate key value'), { code: '23505', constraint });

  it('names the constraint, also through a wrapping cause', () => {
    expect(
      isUniqueViolation(violation('actions_one_live_offer_uq'), 'actions_one_live_offer_uq'),
    ).toBe(true);
    expect(
      isUniqueViolation(
        new Error('query failed', { cause: violation('actions_one_live_offer_uq') }),
        'actions_one_live_offer_uq',
      ),
    ).toBe(true);
  });

  it('is false for another constraint, another code or a non-error', () => {
    expect(
      isUniqueViolation(violation('runs_one_active_per_session_uq'), 'actions_one_live_offer_uq'),
    ).toBe(false);
    expect(
      isUniqueViolation(
        Object.assign(new Error('x'), { code: '23503', constraint: 'actions_session_fk' }),
        'actions_session_fk',
      ),
    ).toBe(false);
    expect(isUniqueViolation('23505', 'actions_one_live_offer_uq')).toBe(false);
  });
});
