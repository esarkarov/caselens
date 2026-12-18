import ts from 'typescript';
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

function publicExportNames(indexTestFile: string | undefined): string[] {
  if (!indexTestFile) throw new Error('Call publicExportNames from a running test');
  const entry = indexTestFile.replace(/index\.test\.ts$/, 'index.ts');
  const configPath = ts.findConfigFile(entry.replace(/index\.ts$/, ''), (path) =>
    ts.sys.fileExists(path),
  );
  if (!configPath) throw new Error(`No tsconfig.json above ${entry}`);
  const read = ts.readConfigFile(configPath, (path) => ts.sys.readFile(path));
  if (read.error) throw new Error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  const { options } = ts.parseJsonConfigFileContent(
    read.config,
    ts.sys,
    configPath.replace(/tsconfig\.json$/, ''),
  );
  const program = ts.createProgram([entry], { ...options, noEmit: true });
  const source = program.getSourceFile(entry);
  const checker = program.getTypeChecker();
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) throw new Error(`No module found at ${entry}`);
  return checker
    .getExportsOfModule(module)
    .map((symbol) => symbol.name)
    .toSorted();
}

/** Parsing the entry's whole program takes well under a second idle, but past 5 s on a busy machine. */
const TYPESCRIPT_PROGRAM_TIMEOUT_MS = 60_000;

describe('@caselens/contracts public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/contracts');
  });

  it(
    'changes its exports only through a Gate A review',
    () => {
      expect(
        publicExportNames(expect.getState().testPath),
        'Every added, removed or renamed export needs the owner-approved Gate A review of ADR 0008; the owner commits the updated snapshot',
      ).toMatchSnapshot();
    },
    TYPESCRIPT_PROGRAM_TIMEOUT_MS,
  );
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
