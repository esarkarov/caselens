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
// kebab-case stem plus lowercase suffixes: `case-list.test.tsx`, `not-found.test.tsx`, `globals.css`.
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

/** The slices whose files all have their folder (ADR 0016). Each batch of the migration adds its own. */
const FINISHED_SLICES = [
  'entities/case',
  'entities/person',
  'entities/policy',
  'entities/session',
  'features/approvals',
  'features/audit',
  'features/auth',
  'features/cases',
  'features/home',
  'features/navigation',
  'features/policies',
  'features/settings',
  'features/usage',
  'features/workspace',
];

const RESPONSIBILITY_FOLDERS = new Set([
  'api',
  'components',
  'config',
  'constants',
  'hooks',
  'models',
  'schemas',
  'testing',
  'utils',
]);

/** What the owner approved at the root of one slice, beside `index.ts` and `README.md`. */
const ROOT_FILE_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  'entities/session': ['rules.ts'],
};

/** @param files POSIX paths under src/ */
function sliceRootErrors(slice: string, files: readonly string[]): string[] {
  const rootFiles = ['index.ts', 'README.md', ...(ROOT_FILE_EXCEPTIONS[slice] ?? [])];
  const own = files
    .filter((file) => file.startsWith(`${slice}/`))
    .map((file) => file.slice(slice.length + 1));
  if (!own.includes('index.ts')) return [`${slice}: has no index.ts`];
  return own.flatMap((file) => {
    const [first = '', ...rest] = file.split('/');
    if (rest.length === 0) {
      return rootFiles.includes(first) ? [] : [`${slice}: "${first}" stands at the root`];
    }
    return RESPONSIBILITY_FOLDERS.has(first) ? [] : [`${slice}: "${first}/" is no approved folder`];
  });
}

describe('the root of a finished slice', () => {
  it('holds only the approved files and folders', () => {
    const files = listFiles(WEB_SRC);
    expect(FINISHED_SLICES.flatMap((slice) => sliceRootErrors(slice, files))).toEqual([]);
  });

  it('accepts the approved files and folders', () => {
    const files = [
      'entities/session/index.ts',
      'entities/session/rules.ts',
      'entities/session/README.md',
      'entities/session/utils/offer.ts',
      'entities/session/utils/offer.test.ts',
      'features/cases/queries.ts',
    ];
    expect(sliceRootErrors('entities/session', files)).toEqual([]);
  });

  it.each([
    ['queries.ts', '"queries.ts" stands at the root'],
    ['queries.test.ts', '"queries.test.ts" stands at the root'],
    ['rules.ts', '"rules.ts" stands at the root'],
    ['util/money.ts', '"util/" is no approved folder'],
    ['domain/money.ts', '"domain/" is no approved folder'],
  ])('rejects %s', (file, error) => {
    const files = ['features/cases/index.ts', `features/cases/${file}`];
    expect(sliceRootErrors('features/cases', files)).toEqual([`features/cases: ${error}`]);
  });

  it('rejects a slice that does not exist', () => {
    expect(sliceRootErrors('features/case', ['features/cases/index.ts'])).toEqual([
      'features/case: has no index.ts',
    ]);
  });
});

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
    'app/not-found.test.tsx',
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
