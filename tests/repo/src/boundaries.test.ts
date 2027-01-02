import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { ESLint } from 'eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  FOLDER_VIOLATIONS,
  LINT_CLEAN,
  LINT_VIOLATIONS,
  REPO_ROOT,
  TRANSPORT_PASSED_IN,
  VIOLATIONS,
  createFixtureRepo,
  runChecker,
  violationFiles,
  type CheckResult,
  type FixtureRepo,
} from './fixture-repo';

type Patterns = string | readonly string[] | undefined;

interface Rule {
  readonly name: string;
  readonly from: { readonly path?: Patterns };
  readonly to: { readonly path?: Patterns };
}

const patternsOf = (patterns: Patterns): readonly string[] =>
  typeof patterns === 'string' ? [patterns] : (patterns ?? []);

async function configuredRules(): Promise<Rule[]> {
  const url = pathToFileURL(path.join(REPO_ROOT, '.dependency-cruiser.cjs')).href;
  const config = (await import(url)) as { default: { forbidden: Rule[] } };
  return config.default.forbidden;
}

/** The rules that FOLDER_VIOLATIONS plants something for. */
async function folderRules(): Promise<Rule[]> {
  const names = new Set(FOLDER_VIOLATIONS.map(({ rule }) => rule));
  return (await configuredRules()).filter(({ name }) => names.has(name));
}

/** The folders, files and packages that a pattern names, without file extensions. */
const namesIn = (patterns: Patterns): string[] =>
  patternsOf(patterns).flatMap(
    (pattern) => pattern.replaceAll(/\\\.\w+/g, '').match(/@?[a-z][\w-]*/g) ?? [],
  );

/**
 * A pattern with a wrong name matches nothing and reports nothing. So every name in the "path" of a
 * rule must stand in a path that the checker reported for this rule. A wrong name in "pathNot" makes
 * the rule stricter, and the clean fixture fails.
 */
function unprovenNames(rule: Rule, output: string): string[] {
  const reported = output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith(`x ${rule.name}  `))
    .map((line) => line.slice(`x ${rule.name}  `.length).split(' -> '));
  return (['from', 'to'] as const).flatMap((side, index) => {
    const segments = new Set(
      reported.flatMap((ends) => (ends[index] ?? '').split('/').map((part) => part.split('.')[0])),
    );
    return namesIn(rule[side].path)
      .filter((name) =>
        name.endsWith('-')
          ? ![...segments].some((segment) => segment?.startsWith(name))
          : !segments.has(name),
      )
      .map((name) => `${rule.name} ${side}: ${name}`);
  });
}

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

  it.each(FOLDER_VIOLATIONS)('reports $rule for every planted import of $file', (planted) => {
    const lines = violated.output.split('\n').map((line) => line.trim());
    const missing = (planted.reported ?? planted.targets).filter(
      (target) => !lines.includes(`x ${planted.rule}  ${planted.file} -> ${target}`),
    );
    expect(missing).toEqual([]);
  });

  it('has a planted violation for every web rule', async () => {
    const planted = new Set(
      [...VIOLATIONS, ...FOLDER_VIOLATIONS].map(({ rule }) => rule.split(':')[0]),
    );
    const names = (await configuredRules()).map(({ name }) => name.split(':')[0] ?? name);
    expect(names.filter((name) => name.startsWith('web-') && !planted.has(name))).toEqual([]);
  });

  it('has a planted violation for every folder and package that a folder rule names', async () => {
    const rules = await folderRules();
    expect(rules.length).toBeGreaterThan(0);
    expect(rules.flatMap((rule) => unprovenNames(rule, violated.output))).toEqual([]);
  });

  it.each([
    ['from', 'web-pure-folders', 'utils', 'util'],
    ['to', 'web-pure-folders', 'hooks', 'hook'],
    ['to', 'web-pure-folders', 'services', 'service'],
    ['from', 'web-services-no-ui', 'services', 'service'],
    ['from', 'web-services-transport-passed-in', 'services', 'service'],
    ['to', 'web-components-no-services', 'services', 'service'],
    ['to', 'web-api-no-ui', 'radix-ui', 'radix'],
    ['from', 'web-api-transport-passed-in', 'session-stream', 'stream-session'],
    ['from', 'web-api-transport-passed-in', 'run-events', 'events-run'],
    ['from', 'web-api-transport-passed-in', 'surface-origin', 'origin-surface'],
    ['to', 'web-layered-api-importers', 'api', 'apis'],
    ['to', 'web-layered-mapper-importers', 'mappers', 'mapper'],
    ['to', 'web-layered-repository-importers', 'repositories', 'stores'],
    ['from', 'web-layered-no-ui', 'repositories', 'stores'],
  ] as const)('notices a wrong name in "%s" of %s: %s as %s', async (side, name, right, wrong) => {
    const rule = (await folderRules()).find((candidate) => candidate.name === name);
    if (rule === undefined) throw new Error(`${name} does not exist`);
    const misspelled = {
      ...rule,
      [side]: { path: patternsOf(rule[side].path).map((path) => path.replaceAll(right, wrong)) },
    };
    expect(unprovenNames(misspelled, violated.output)).toContain(`${name} ${side}: ${wrong}`);
  });
});

describe('the files that web-api-transport-passed-in names', () => {
  it.each(TRANSPORT_PASSED_IN)('keeps %s in the place of the rule', (file) => {
    const features = path.join(REPO_ROOT, 'apps/web/src/features');
    expect(existsSync(path.join(features, file))).toBe(true);
  });
});

describe('the lint limits of the web folders', () => {
  // The real configuration, so a later block that replaces the options is noticed. The planted
  // files do not exist, so the rules that need types stay off.
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
    ruleFilter: ({ ruleId }) => ruleId === 'no-restricted-imports',
  });
  const messagesFor = async (file: string, source: string) => {
    const results = await eslint.lintText(source, { filePath: path.join(REPO_ROOT, file) });
    expect(results).toHaveLength(1);
    return results.flatMap((result) => result.messages.map(({ message }) => message));
  };

  it.each(LINT_VIOLATIONS)('refuses $source in $file', async ({ file, source, message }) => {
    expect((await messagesFor(file, source)).join('\n')).toContain(message);
  });

  it.each(LINT_CLEAN)('allows $source in $file', async ({ file, source }) => {
    expect(await messagesFor(file, source)).toEqual([]);
  });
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
      'apps/web/src/app/providers.tsx',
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
