import { rmSync } from 'node:fs';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  VIOLATIONS,
  createFixtureRepo,
  runChecker,
  violationFiles,
  type CheckResult,
  type FixtureRepo,
} from './fixture-repo';

describe('check:boundaries on the real repository', () => {
  it('passes on the clean tree', async () => {
    const result = await runChecker();

    expect(result.output).toContain('Boundary check passed');
    expect(result.exitCode).toBe(0);
  });
});

describe('check:boundaries on a fixture monorepo', () => {
  let repo: FixtureRepo;
  let clean: CheckResult;
  let violated: CheckResult;

  beforeAll(async () => {
    repo = createFixtureRepo();
    clean = await runChecker(repo.root);
    repo.write(violationFiles());
    violated = await runChecker(repo.root);
  });

  afterAll(() => {
    repo.dispose();
  });

  it('passes before any violation is introduced', () => {
    expect(clean.output).toContain('Boundary check passed');
    expect(clean.exitCode).toBe(0);
  });

  it('fails once violations are introduced', () => {
    expect(violated.output).toContain('Boundary check failed');
    expect(violated.exitCode).toBe(1);
  });

  it.each(VIOLATIONS.map((violation) => [violation.rule, violation.file]))(
    'reports %s in %s',
    (rule, file) => {
      const reported = violated.output
        .split('\n')
        .some((line) => line.includes(`${rule}  ${file}`));
      expect(reported, violated.output).toBe(true);
    },
  );
});

describe('check:boundaries never drops @/ imports', () => {
  let withoutPaths: CheckResult;
  let withoutTsconfig: CheckResult;

  beforeAll(async () => {
    const repo = createFixtureRepo();
    try {
      repo.write({ 'apps/web/tsconfig.json': JSON.stringify({ compilerOptions: {} }) });
      withoutPaths = await runChecker(repo.root);
      rmSync(path.join(repo.root, 'apps/web/tsconfig.json'));
      withoutTsconfig = await runChecker(repo.root);
    } finally {
      repo.dispose();
    }
  });

  it('reports every alias import as unresolvable when tsconfig has no paths', () => {
    expect(withoutPaths.exitCode).toBe(1);
    for (const file of [
      'apps/web/src/app/layout.tsx',
      'apps/web/src/shared/lib/providers.tsx',
      'apps/web/src/features/approvals/index.ts',
    ]) {
      expect(withoutPaths.output, file).toContain(`no-unresolvable  ${file} -> @/`);
    }
  });

  it('fails when the web tsconfig is missing', () => {
    expect(withoutTsconfig.exitCode).not.toBe(0);
    expect(withoutTsconfig.output).not.toContain('Boundary check passed');
  });
});
