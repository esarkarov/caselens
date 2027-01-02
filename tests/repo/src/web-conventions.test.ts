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

const RESPONSIBILITY_FOLDERS = new Set([
  'api',
  'config',
  'constants',
  'hooks',
  'models',
  'schemas',
  'testing',
  'ui',
  'utils',
]);

/** Only a feature owns a workflow with guarded state; an entity does not. */
const FEATURE_FOLDERS = new Set([...RESPONSIBILITY_FOLDERS, 'services']);

/** The features with the chain API -> mapper -> repository -> hook -> component. */
const LAYERED_SLICES = new Set(['features/approvals']);
const LAYERED_FOLDERS = new Set([...FEATURE_FOLDERS, 'mappers', 'repositories']);

function foldersOf(slice: string): ReadonlySet<string> {
  if (LAYERED_SLICES.has(slice)) return LAYERED_FOLDERS;
  return slice.startsWith('features/') ? FEATURE_FOLDERS : RESPONSIBILITY_FOLDERS;
}

/** The folder names that ADR 0016 and its amendments replaced. Refused at any depth of a slice. */
const REPLACED_FOLDERS = new Set(['application', 'components', 'domain', 'infrastructure']);

/** What the owner approved at the root of one slice, beside `index.ts` and `README.md`. */
const ROOT_FILE_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  'entities/session': ['rules.ts'],
};

/** @param own POSIX paths inside the slice */
function sliceErrors(slice: string, own: readonly string[]): string[] {
  const rootFiles = ['index.ts', 'README.md', ...(ROOT_FILE_EXCEPTIONS[slice] ?? [])];
  const folders = foldersOf(slice);
  const errors = own.flatMap((file) => {
    const [first = '', ...rest] = file.split('/');
    if (rest.length === 0) {
      return rootFiles.includes(first) ? [] : [`${slice}: "${first}" stands at the root`];
    }
    if (!folders.has(first)) return [`${slice}: "${first}/" is no approved folder`];
    return rest
      .slice(0, -1)
      .filter((folder) => REPLACED_FOLDERS.has(folder))
      .map((folder) => `${slice}: "${folder}/" is no approved folder`);
  });
  return own.includes('index.ts') ? errors : [`${slice}: has no index.ts`, ...errors];
}

/**
 * Every folder in features/ and entities/ is a slice, so a new one is checked from its first file.
 *
 * @param files POSIX paths under src/
 */
function slicesOf(files: readonly string[]): Map<string, string[]> {
  const slices = new Map<string, string[]>();
  for (const file of files) {
    const [level = '', name = '', ...rest] = file.split('/');
    if ((level !== 'features' && level !== 'entities') || rest.length === 0) continue;
    const slice = `${level}/${name}`;
    slices.set(slice, [...(slices.get(slice) ?? []), rest.join('/')]);
  }
  return slices;
}

/** @param files POSIX paths under src/ */
function structureErrors(files: readonly string[]): string[] {
  const loose = files.filter((file) => /^(?:features|entities)\/[^/]+$/.test(file));
  return [
    ...loose.map((file) => `"${file}" stands outside a slice`),
    ...[...slicesOf(files)].flatMap(([slice, own]) => sliceErrors(slice, own)),
  ];
}

describe('the structure of every feature and entity', () => {
  it('holds only the approved files and folders', () => {
    const files = listFiles(WEB_SRC);
    const slices = [...slicesOf(files).keys()];
    expect(slices).toEqual(expect.arrayContaining(['entities/session', 'features/workspace']));
    expect(structureErrors(files)).toEqual([]);
  });

  it('accepts the approved files and folders', () => {
    const files = [
      'entities/session/index.ts',
      'entities/session/rules.ts',
      'entities/session/README.md',
      'entities/session/utils/offer.ts',
      'entities/session/utils/offer.test.ts',
      'features/approvals/index.ts',
      'features/approvals/mappers/approval-request-mapper.ts',
      'features/approvals/repositories/approvals-repository.ts',
      'features/cases/index.ts',
      'features/cases/ui/rows/row.tsx',
      'features/workspace/index.ts',
      'features/workspace/services/workspace-command-service.ts',
      'app/page.tsx',
      'shared/ui/button.tsx',
    ];
    expect(structureErrors(files)).toEqual([]);
  });

  it.each([
    ['queries.ts', '"queries.ts" stands at the root'],
    ['queries.test.ts', '"queries.test.ts" stands at the root'],
    ['rules.ts', '"rules.ts" stands at the root'],
    ['util/money.ts', '"util/" is no approved folder'],
    ['domain/money.ts', '"domain/" is no approved folder'],
    ['application/send.ts', '"application/" is no approved folder'],
    ['infrastructure/queries.ts', '"infrastructure/" is no approved folder'],
    ['utils/domain/money.ts', '"domain/" is no approved folder'],
    ['service/send.ts', '"service/" is no approved folder'],
    ['components/screen.tsx', '"components/" is no approved folder'],
    ['ui/components/screen.tsx', '"components/" is no approved folder'],
    ['mappers/case-mapper.ts', '"mappers/" is no approved folder'],
    ['repositories/cases-repository.ts', '"repositories/" is no approved folder'],
  ])('rejects %s in a feature and in an entity', (file, error) => {
    for (const slice of ['features/new-feature', 'entities/new-entity']) {
      const files = [`${slice}/index.ts`, `${slice}/${file}`];
      expect(structureErrors(files)).toEqual([`${slice}: ${error}`]);
    }
  });

  it('rejects services/ in an entity', () => {
    expect(
      structureErrors(['entities/session/index.ts', 'entities/session/services/send.ts']),
    ).toEqual(['entities/session: "services/" is no approved folder']);
  });

  it('rejects a slice without an entry', () => {
    expect(structureErrors(['features/new-feature/ui/screen.tsx'])).toEqual([
      'features/new-feature: has no index.ts',
    ]);
  });

  it('rejects a file outside a slice', () => {
    expect(structureErrors(['features/money.ts'])).toEqual([
      '"features/money.ts" stands outside a slice',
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
    'features/cases/ui/case-list.test.tsx',
    'features/cases/hooks/use-case-filters.ts',
    'features/cases/README.md',
    'app/globals.css',
    'app/(app)/cases/[caseId]/edit/page.tsx',
    'features/cases/ui/rows/row.tsx',
  ])('accepts %s', (file) => {
    expect(conventionErrors(file)).toEqual([]);
  });

  it.each([
    ['features/cases/ui/CaseList.tsx', 'not kebab-case'],
    ['features/cases/utils/case_list.ts', 'not kebab-case'],
    ['features/caseList/index.ts', 'not kebab-case'],
    ['app/(App)/page.tsx', 'not kebab-case'],
    ['app/(app)/cases/[caseId]/edit/history/page.tsx', 'exceeds 4'],
    ['features/cases/ui/rows/cells/cell.tsx', 'exceeds 4'],
  ])('rejects %s', (file, error) => {
    expect(conventionErrors(file).join('; ')).toContain(error);
  });
});
