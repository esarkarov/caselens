import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * A Server Component that imports a constant from a file with `'use client'` gets a reference and
 * not the value, so its classes are missing in the HTML. Next.js reports nothing.
 */
const WEB_SRC = path.join(REPO_ROOT, 'apps', 'web', 'src');

const LAYOUT = 'features/approvals/constants/request-layout.ts';
const SKELETON = 'features/approvals/ui/request-skeleton.tsx';

const CONSTANT = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;

/** POSIX path under src/ and the source of each file. */
type Sources = ReadonlyMap<string, string>;

interface Link {
  readonly target: string;
  /** The names as the other file exports them. */
  readonly names: readonly string[];
  readonly isExport: boolean;
}

const statementsOf = (file: string, source: string) =>
  ts.createSourceFile(file, source, ts.ScriptTarget.Latest, false).statements;

function isClientFile(file: string, files: Sources): boolean {
  const first = statementsOf(file, files.get(file) ?? '')[0];
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isStringLiteral(first.expression) &&
    first.expression.text === 'use client'
  );
}

function namedElements(statement: ts.ImportDeclaration | ts.ExportDeclaration) {
  const named = ts.isImportDeclaration(statement)
    ? statement.importClause?.namedBindings
    : statement.exportClause;
  if (named === undefined || !(ts.isNamedImports(named) || ts.isNamedExports(named))) return [];
  return [...named.elements].filter(({ isTypeOnly }) => !isTypeOnly);
}

/** The imports and re-exports of values that lead to another file of src/. */
function linksOf(file: string, files: Sources): Link[] {
  return statementsOf(file, files.get(file) ?? '').flatMap((statement) => {
    const isExport = ts.isExportDeclaration(statement);
    if (!isExport && !ts.isImportDeclaration(statement)) return [];
    const isTypeOnly = isExport
      ? statement.isTypeOnly
      : statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
    const { moduleSpecifier } = statement;
    if (isTypeOnly || moduleSpecifier === undefined) return [];
    if (!ts.isStringLiteral(moduleSpecifier)) return [];

    const base = moduleSpecifier.text.startsWith('@/')
      ? moduleSpecifier.text.slice(2)
      : path.posix.join(path.posix.dirname(file), moduleSpecifier.text);
    const target = ['.ts', '.tsx', '/index.ts']
      .map((end) => `${base}${end}`)
      .find((name) => files.has(name));
    if (target === undefined) return [];
    const names = namedElements(statement).map(({ name, propertyName }) => {
      return (propertyName ?? name).text;
    });
    return [{ target, names, isExport }];
  });
}

/** What runs on the server: `app/` and all it reaches, up to the first file with `'use client'`. */
function serverFiles(files: Sources): Set<string> {
  const reached = new Set<string>();
  const visit = (file: string): void => {
    if (reached.has(file) || isClientFile(file, files)) return;
    reached.add(file);
    for (const { target } of linksOf(file, files)) visit(target);
  };
  for (const file of files.keys()) if (file.startsWith('app/')) visit(file);
  return reached;
}

/** The file that a name comes from, through every `export { … } from`. */
function homeOf(name: string, file: string, files: Sources): string {
  if (isClientFile(file, files)) return file;
  const next = linksOf(file, files).find((link) => link.isExport && link.names.includes(name));
  return next === undefined ? file : homeOf(name, next.target, files);
}

function lostConstants(files: Sources): string[] {
  return [...serverFiles(files)].flatMap((file) =>
    linksOf(file, files)
      .filter(({ isExport }) => !isExport)
      .flatMap(({ target, names }) =>
        names
          .filter((name) => CONSTANT.test(name))
          .map((name) => ({ name, home: homeOf(name, target, files) }))
          .filter(({ home }) => isClientFile(home, files))
          .map(({ name, home }) => `${file}: ${name} of ${home}`),
      ),
  );
}

const webSources: Sources = new Map(
  readdirSync(WEB_SRC, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name))
    .filter((entry) => !/\.(?:test|stories)\.tsx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => [
      path.relative(WEB_SRC, file).split(path.sep).join('/'),
      readFileSync(file, 'utf8'),
    ]),
);

describe('constants of apps/web/src', () => {
  it('never reach a Server Component from a file with "use client"', () => {
    expect(lostConstants(webSources)).toEqual([]);
  });

  it('that the skeleton of an approval request needs stand in a file without "use client"', () => {
    expect([...webSources.keys()]).toEqual(expect.arrayContaining([LAYOUT, SKELETON]));
    expect(isClientFile(LAYOUT, webSources)).toBe(false);
    expect(isClientFile(SKELETON, webSources)).toBe(false);
    const fromLayout = linksOf(SKELETON, webSources).find(({ target }) => target === LAYOUT);
    expect(fromLayout?.names.toSorted()).toEqual([
      'DECISION_PANEL_PLACE',
      'REQUEST_COLUMNS',
      'REQUEST_FRAME',
    ]);
  });

  const CARD = "'use client';\n\nexport const FRAME = 'p-2';\n";
  const withFiles = (files: Readonly<Record<string, string>>): Sources =>
    new Map(Object.entries({ 'ui/card.tsx': CARD, ...files }));

  it.each([
    "import { FRAME } from '@/ui/card';",
    "import { Card, FRAME } from '../ui/card';",
    "import { FRAME as CLASSES } from '@/ui/card';",
  ])('are found in %s', (source) => {
    expect(lostConstants(withFiles({ 'app/page.tsx': source }))).toEqual([
      'app/page.tsx: FRAME of ui/card.tsx',
    ]);
  });

  it('are found behind a skeleton and an index.ts', () => {
    const files = withFiles({
      'app/page.tsx': "import { Loading } from '@/ui';",
      'ui/index.ts': "export { Loading } from './loading';\nexport { FRAME } from './card';",
      'ui/loading.tsx': "import { FRAME } from '@/ui';",
    });
    expect(lostConstants(files)).toEqual(['ui/loading.tsx: FRAME of ui/card.tsx']);
  });

  it.each([
    ['a component', { 'app/page.tsx': "import { Card } from '@/ui/card';" }],
    ['a type', { 'app/page.tsx': "import type { FRAME } from '@/ui/card';" }],
    [
      'a page in the browser',
      { 'app/page.tsx': "'use client';\nimport { FRAME } from '@/ui/card';" },
    ],
    [
      'a skeleton that only the browser draws',
      {
        'app/page.tsx': "import { Screen } from '@/ui/screen';",
        'ui/screen.tsx': "'use client';\nimport { Loading } from './loading';",
        'ui/loading.tsx': "import { FRAME } from './card';",
      },
    ],
  ])('are no problem for %s', (_, files) => {
    expect(lostConstants(withFiles(files))).toEqual([]);
  });
});
