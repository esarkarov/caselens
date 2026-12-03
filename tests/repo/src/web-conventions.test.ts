import { readdirSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');

/** ADR 0001 amendments: at most 4 folders inside src/. Route groups `(…)` do not count. */
const MAX_DEPTH = 4;

const KEBAB = '[a-z0-9]+(?:-[a-z0-9]+)*';
const CAMEL = '[a-z][a-zA-Z0-9]*';
const ROUTE_GROUP = new RegExp(`^\\(${KEBAB}\\)$`);
const FOLDER = new RegExp(
  `^(?:${KEBAB}|\\(${KEBAB}\\)|\\[${CAMEL}\\]|\\[\\.\\.\\.${CAMEL}\\]|\\[\\[\\.\\.\\.${CAMEL}\\]\\])$`,
);
// kebab-case stem plus lowercase suffixes: `gallery.test.tsx`, `page.dev.tsx`, `globals.css`.
const FILE = new RegExp(`^${KEBAB}(?:\\.[a-z0-9]+)+$`);
const FILE_EXCEPTIONS = new Set(['README.md']);

/** @param relative POSIX path of a file under src/ */
function conventionErrors(relative: string): string[] {
  const segments = relative.split('/');
  const fileName = segments.pop() ?? '';
  const errors: string[] = [];
  for (const folder of segments) {
    if (!FOLDER.test(folder)) errors.push(`folder "${folder}" is not kebab-case`);
  }
  if (!FILE.test(fileName) && !FILE_EXCEPTIONS.has(fileName)) {
    errors.push(`file "${fileName}" is not kebab-case`);
  }
  const depth = segments.filter((folder) => !ROUTE_GROUP.test(folder)).length;
  if (depth > MAX_DEPTH) errors.push(`folder depth ${String(depth)} exceeds ${String(MAX_DEPTH)}`);
  return errors;
}

function listFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      path.relative(dir, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'),
    );
}

describe('apps/web/src naming and depth', () => {
  it('has kebab-case names and at most 4 counted folders', () => {
    const files = listFiles(WEB_SRC);
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((file) =>
      conventionErrors(file).map((error) => `${file}: ${error}`),
    );
    expect(violations).toEqual([]);
  });

  it.each([
    'app/(app)/cases/[caseId]/page.tsx',
    'app/(auth)/sign-in/page.tsx',
    'app/dev/components/page.dev.tsx',
    'app/docs/[...slug]/page.tsx',
    'app/docs/[[...slug]]/page.tsx',
    'features/cases/components/case-list.test.tsx',
    'features/cases/use-case-filters.ts',
    'features/cases/README.md',
    'app/globals.css',
    'app/(app)/cases/[caseId]/edit/page.tsx',
    'features/cases/components/rows/row.tsx',
  ])('accepts %s', (file) => {
    expect(conventionErrors(file)).toEqual([]);
  });

  it.each([
    ['features/cases/components/CaseList.tsx', 'not kebab-case'],
    ['features/cases/case_list.ts', 'not kebab-case'],
    ['features/caseList/index.ts', 'not kebab-case'],
    ['app/(App)/page.tsx', 'not kebab-case'],
    ['app/(app)/cases/[caseId]/edit/history/page.tsx', 'exceeds 4'],
    ['features/cases/components/rows/cells/cell.tsx', 'exceeds 4'],
  ])('rejects %s', (file, error) => {
    expect(conventionErrors(file).join('; ')).toContain(error);
  });
});
