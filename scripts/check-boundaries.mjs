import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { createEnvAccessConfig } from '@caselens/config/eslint';
import { cruise } from 'dependency-cruiser';
import extractDepcruiseOptions from 'dependency-cruiser/config-utl/extract-depcruise-options';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';
import { ESLint } from 'eslint';

const REPO_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEPCRUISE_CONFIG = path.join(REPO_ROOT, '.dependency-cruiser.cjs');
const SCANNED_DIRS = ['apps', 'packages', 'tests'];

/**
 * @param {string} root
 * @param {string[]} targets
 * @returns {Promise<string[]>}
 */
async function checkImports(root, targets) {
  const options = await extractDepcruiseOptions(DEPCRUISE_CONFIG);
  // The cruise API does not read options.tsConfig itself: resolve the file against the
  // cruise root and pass it parsed. A missing or invalid tsconfig throws, so the check
  // fails instead of silently resolving no `@/` imports.
  const tsConfigFile = options.tsConfig?.fileName
    ? path.resolve(root, options.tsConfig.fileName)
    : undefined;
  const tsConfig = tsConfigFile ? extractTSConfig(tsConfigFile) : undefined;
  const previousCwd = process.cwd();
  process.chdir(root);
  try {
    const result = await cruise(
      targets,
      {
        ...options,
        ...(tsConfigFile ? { tsConfig: { fileName: tsConfigFile } } : {}),
        baseDir: root,
        outputType: 'json',
      },
      {},
      tsConfig ? { tsConfig } : {},
    );
    const output = typeof result.output === 'string' ? JSON.parse(result.output) : result.output;
    /** @type {import('dependency-cruiser').IViolation[]} */
    const violations = output.summary.violations;
    return violations.map((violation) => {
      const target = violation.cycle
        ? violation.cycle.map((step) => step.name).join(' -> ')
        : violation.to;
      return `${violation.rule.name}  ${violation.from} -> ${target}`;
    });
  } finally {
    process.chdir(previousCwd);
  }
}

/**
 * @param {string} root
 * @param {string[]} targets
 * @returns {Promise<string[]>}
 */
async function checkEnvAccess(root, targets) {
  const eslint = new ESLint({
    cwd: root,
    overrideConfigFile: true,
    overrideConfig: createEnvAccessConfig(),
    errorOnUnmatchedPattern: false,
  });
  const results = await eslint.lintFiles(targets);
  return results.flatMap((result) =>
    result.messages.map((message) => {
      const file = path.relative(root, result.filePath).split(path.sep).join('/');
      const rule = message.ruleId ? 'env-access' : 'parse-error';
      return `${rule}  ${file}:${String(message.line)}:${String(message.column)}  ${message.message}`;
    }),
  );
}

async function main() {
  const { values } = parseArgs({ options: { root: { type: 'string' } } });
  const root = path.resolve(values.root ?? REPO_ROOT);
  const targets = SCANNED_DIRS.filter((dir) => existsSync(path.join(root, dir)));

  const [importViolations, envViolations] = await Promise.all([
    checkImports(root, targets),
    checkEnvAccess(root, targets),
  ]);
  const violations = [...importViolations, ...envViolations];

  if (violations.length > 0) {
    process.stderr.write(
      `Boundary check failed with ${String(violations.length)} violation(s):\n` +
        violations.map((line) => `  x ${line}`).join('\n') +
        '\n',
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`Boundary check passed (${targets.join(', ')}).\n`);
}

await main();
